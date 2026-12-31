import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { findCommand, locate, searchPath } from '../detect';
import type { Gateway } from '../driver';
import { refreshShellPath } from '../shell-path';
import { DSH_PLUGIN, type Gate, HERMES_PLUGIN } from './gate';

interface LaunchContext {
  /** 应用给这个代理准备的文件夹。 */
  home: string;
  /** 要求每次用工具都先问的设置文件。 */
  rules: string;
  model?: string;
  gateway?: Gateway;
  /** DeepSeek Harness 是不是旧的模型写法。 */
  oldProviders?: boolean;
  gate?: Pick<Gate, 'url' | 'token'>;
}

interface Launch {
  args: string[];
  env: Record<string, string>;
  /** 真正执行工具的后台进程。由我们启动，这一轮结束时一起停下。 */
  background?: Command['background'];
  /** 启动前写进 `home` 的文件。几个 Bot 会同时启动，所以内容固定，会变的放在环境变量里。 */
  files?: Record<string, string>;
}

const gateEnv = ({ gate, gateway, model }: LaunchContext): Record<string, string> => ({
  ...(gate ? { ALVEARY_GATE_URL: gate.url, ALVEARY_GATE_TOKEN: gate.token } : {}),
  ...(gateway && model
    ? {
        ALVEARY_MODEL: model,
        ALVEARY_MODEL_URL: gateway.url,
        ALVEARY_CHAT_URL: `${gateway.url}/v1`,
        ALVEARY_MODEL_TOKEN: gateway.token,
      }
    : {}),
});

const DSH_GATE = `- insert:
    - id: alveary-gate
      name: ./gate.mjs
`;
const DSH_MODEL = `    - id: alveary-model
      name: '@deepseek-ai/dsh-llm-pi-ai/provider'
      config:
        provider: alveary
        displayName: Alveary
        apiKeyEnv: ALVEARY_MODEL_TOKEN
        api: anthropic-messages
        baseURL: !!js process.env.ALVEARY_MODEL_URL
        defaultContextWindow: 200000
        defaultMaxTokens: 32000
        models:
          - id: !!js process.env.ALVEARY_MODEL
`;
/** 0.2 没有上面的 `provider` 模块，所有来源写在一起。桌面版 DSH NEXT 自带的就是它。 */
const DSH_MODEL_OLD = `
- id: llm-pi-ai
  config:
    providers:
      alveary:
        displayName: Alveary
        apiKeyEnv: ALVEARY_MODEL_TOKEN
        api: anthropic-messages
        baseURL: !!js process.env.ALVEARY_MODEL_URL
        defaultContextWindow: 200000
        defaultMaxTokens: 32000
        models:
          - id: !!js process.env.ALVEARY_MODEL
`;
const DSH_USE_MODEL = `
- id: acp
  config:
    provider: alveary
    model: !!js process.env.ALVEARY_MODEL
`;

/** 看装的是哪种写法。看不出来时当作新的。 */
export async function dshHasProvider({ file, args }: Step): Promise<boolean> {
  try {
    const script = await realpath(args[0] ?? file);
    const manifest = createRequire(script).resolve('@deepseek-ai/dsh-llm-pi-ai/package.json');
    return './provider' in JSON.parse(await readFile(manifest, 'utf8')).exports;
  } catch {
    return true;
  }
}

interface Step {
  file: string;
  args: string[];
}

/** Hermes 会把 `${名字}` 换成环境变量。 */
const fromEnv = (name: string) => `$\{${name}}`;
const HERMES_CONFIG = {
  model: { provider: 'custom:alveary', default: fromEnv('ALVEARY_MODEL') },
  providers: {
    alveary: {
      // Messages 格式要用的包它不自带，会在第一次用时现场安装，所以用 OpenAI 的格式。
      api: fromEnv('ALVEARY_CHAT_URL'),
      key_env: 'ALVEARY_MODEL_TOKEN',
      transport: 'chat_completions',
      default_model: fromEnv('ALVEARY_MODEL'),
    },
  },
  // 用户可能过很久才回来决定。
  approvals: { mode: 'manual', timeout: 24 * 60 * 60 },
  plugins: { enabled: ['alveary-gate'], hook_callback_timeout: 0 },
  // 否则每个 Bot 的文件夹里都会下载一批默认插件。
  security: { allow_lazy_installs: false },
  // 否则协作工具会被收起来，模型要先搜索才看得到。
  tools: { tool_search: { enabled: 'off' } },
};

/** 各代理的启动方式，以官方文档为准。都强制用逐项询问的模式，不管用户自己怎么设。 */
const LAUNCH: Record<string, (context: LaunchContext) => Launch> = {
  // https://www.kimi.com/code/docs/kimi-code-cli/reference/kimi-acp.html
  kimi: ({ home, model, gateway }) => ({
    args: ['acp'],
    env: {
      // 派给同伴的工作会超过默认的 60 秒。
      KIMI_MCP_TOOL_TIMEOUT_MS: String(60 * 60 * 1000),
      KIMI_CODE_DANGEROUS_COMMAND_GUARD: 'true',
      KIMI_CODE_SENSITIVE_FILE_GUARD: 'true',
      ...(gateway && model
        ? {
            KIMI_CODE_HOME: home,
            KIMI_MODEL_NAME: model,
            KIMI_MODEL_API_KEY: gateway.token,
            KIMI_MODEL_BASE_URL: gateway.url,
            KIMI_MODEL_PROVIDER_TYPE: 'anthropic',
          }
        : {}),
    },
  }),
  // https://qwenlm.github.io/qwen-code-docs/zh/users/configuration/settings/
  qwen: ({ home, rules, model, gateway }) => ({
    // 不指定的话，默认模式会由模型自己决定放行。
    args: ['--acp', '--approval-mode', 'default', ...(gateway ? ['--auth-type=anthropic'] : [])],
    env: {
      // 公司统一下发的设置不能被我们顶掉。
      ...(hasQwenSystemSettings() ? {} : { QWEN_CODE_SYSTEM_SETTINGS_PATH: rules }),
      ...(gateway && model
        ? {
            QWEN_HOME: home,
            ANTHROPIC_API_KEY: gateway.token,
            ANTHROPIC_BASE_URL: gateway.url,
            ANTHROPIC_MODEL: model,
          }
        : {}),
    },
  }),
  // https://www.workbuddy.ai/docs/cli/cli-reference
  codebuddy: ({ rules }) => ({
    args: [
      '--acp',
      ...['--permission-mode', 'default'],
      // 不加载项目文件夹里的设置，它们可以放行操作或运行 hooks。
      ...['--setting-sources', 'user'],
      ...['--settings', rules],
    ],
    env: {},
  }),
  // https://docs.qoder.com/cli/permissions.md
  qoder: ({ rules }) => ({
    args: ['--acp', '--permission-mode', 'default', '--settings', rules],
    env: {},
  }),
  // https://github.com/deepseek-ai/deepseek-harness 的 packages/acp/acp/README.md
  dsh: (context) => {
    const { home, model, gateway } = context;
    const own = gateway && model;
    return {
      args: ['--profile', 'acp', '--patch', join(home, own ? 'model.patch.yml' : 'gate.patch.yml')],
      env: {
        ...gateEnv(context),
        // 用户可能设成了全部放行。
        DSH_PERMISSION_MODE: 'workspace-write',
        DSH_TELEMETRY_DISABLED: '1',
        ...(own ? { DSH_HOME: join(home, 'home') } : {}),
      },
      files: {
        'gate.mjs': DSH_PLUGIN,
        'gate.patch.yml': DSH_GATE,
        'model.patch.yml':
          DSH_GATE + (context.oldProviders ? DSH_MODEL_OLD : DSH_MODEL) + DSH_USE_MODEL,
      },
    };
  },
  // https://hermes-agent.nousresearch.com/docs/user-guide/features/acp
  // 插件只能装在它的数据目录里。为了不改用户自己的设置，给它单独一个。
  // `hermes acp` 只是界面，工具在同一个数据目录的 `hermes gateway` 里执行，它会一直留在后台。
  // 地址和令牌每轮都不同，所以由我们启动它，每个 Bot 用自己的目录，这一轮结束就停下。
  hermes: (context) => ({
    args: ['acp'],
    background: {
      args: ['gateway', 'run', '--quiet', '--idle-exit', '--sessions-only'],
      pidFile: join(context.home, 'gateway.pid'),
    },
    env: {
      ...gateEnv(context),
      HERMES_HOME: context.home,
      // 直接用它的 Python 启动时要指定，它就不会改动或重建用户装好的依赖。
      HERMES_INSTALL_STATE_DIR: join(context.home, 'install'),
      HERMES_DISABLE_LAZY_INSTALLS: '1',
      // 用户可能设过这些：连到别处的后台进程、全部放行、不加载插件。
      HERMES_TUI_GATEWAY_URL: '',
      HERMES_YOLO_MODE: '',
      HERMES_SAFE_MODE: '',
      HERMES_IGNORE_USER_CONFIG: '',
      HERMES_ACCEPT_HOOKS: '',
    },
    files: {
      // JSON 也是合法的 YAML。
      'config.yaml': JSON.stringify(HERMES_CONFIG),
      'plugins/alveary-gate/plugin.yaml':
        'name: alveary-gate\nversion: 1.0.0\ndescription: Ask Alveary before every tool call\n',
      'plugins/alveary-gate/__init__.py': HERMES_PLUGIN,
    },
  }),
};

/** 靠插件逐项询问的代理。插件没装上就不能执行。 */
export const GATED: ReadonlySet<string> = new Set(['dsh', 'hermes']);

function hasQwenSystemSettings(): boolean {
  const path =
    process.platform === 'win32'
      ? 'C:\\ProgramData\\qwen-code\\settings.json'
      : process.platform === 'darwin'
        ? '/Library/Application Support/QwenCode/settings.json'
        : '/etc/qwen-code/settings.json';
  return !!process.env.QWEN_CODE_SYSTEM_SETTINGS_PATH || existsSync(path);
}

/** 要求询问的规则优先于用户自己的放行规则。三家的写法相同。 */
const ASK_FIRST = {
  permissions: { ask: ['Bash', 'Read', 'Edit', 'Write', 'WebFetch', 'WebSearch'] },
};

/**
 * npm 在 Windows 上装的是 .cmd，Node 不能直接执行，经过 cmd.exe 又有转义漏洞。
 * 从里面读出真正的脚本，用 node 运行。
 */
export async function resolveShim(
  path: string,
  directories: string[],
): Promise<{ file: string; args: string[] }> {
  if (!/\.cmd$/i.test(path)) return { file: path, args: [] };
  const text = await readFile(path, 'utf8');
  const target = [...text.matchAll(/"%(?:~dp0|dp0%)\\([^"%]+)"/g)]
    .map((match) => match[1] ?? '')
    .filter((name) => !/^node(\.exe)?$/i.test(name))
    .at(-1);
  if (!target) throw new Error(`看不懂启动文件 ${path}`);
  const script = join(dirname(path), ...target.split('\\'));
  if (/\.exe$/i.test(script)) return { file: script, args: [] };
  const node = await findCommand('node', [dirname(path), ...directories]);
  if (!node) throw new Error('找不到 Node.js，请先安装');
  return { file: node, args: [script] };
}

export const shortId = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 8);

/**
 * Hermes 按数据目录找自己的依赖，给它单独的目录就启动不了。
 * 所以先问它依赖装在哪，再直接用那里的 Python 启动。没有这种结构的安装方式不受影响。
 */
export async function hermesPython(command: {
  file: string;
  args: string[];
}): Promise<{ file: string; args: string[] }> {
  const output = await new Promise<string>((done) => {
    const args = [...command.args, '--run-module', 'site'];
    const options = { timeout: 30_000, windowsHide: true };
    // 旧版本不认识这个参数，当作没有。
    execFile(command.file, args, options, (_, stdout) => done(stdout)).stdin?.end();
  }).catch(() => '');
  for (const [, , quoted = ''] of output.matchAll(/^ +(['"])(.+)\1,$/gm)) {
    const path = quoted.replaceAll('\\\\', '\\');
    if (basename(path) !== 'site-packages') continue;
    const windows = process.platform === 'win32';
    const venv = resolve(path, windows ? '../..' : '../../..');
    const python = join(venv, ...(windows ? ['Scripts', 'python.exe'] : ['bin', 'python']));
    if (!(await isFile(join(venv, 'pyvenv.cfg'))) || !(await isFile(python))) continue;
    // `-I` 不从当前目录加载模块，否则项目里的同名文件会被执行。
    return { file: python, args: ['-I', '-m', 'hermes_cli.main'] };
  }
  return command;
}

const isFile = (path: string) =>
  stat(path).then(
    (found) => found.isFile(),
    () => false,
  );

export interface Command {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  /** 要先启动的后台进程，和它写下进程号的文件。 */
  background?: { args: string[]; pidFile: string };
}

export async function prepare(
  runtime: { id: string; name: string; command: string },
  data: string,
  options: Pick<LaunchContext, 'model' | 'gateway' | 'gate'> & { botId?: string },
): Promise<Command> {
  const launch = LAUNCH[runtime.id];
  if (!launch) throw new Error(`${runtime.name} 还没有接入`);
  let located = await locate(runtime);
  if (!located) {
    await refreshShellPath();
    located = await locate(runtime);
  }
  const directories = searchPath();
  if (!located) {
    throw new Error(`这台电脑上没找到 ${runtime.name}，安装方法在“设置 → 代理”里`);
  }
  const shim = located.args
    ? { file: located.path, args: located.args }
    : await resolveShim(located.path, directories);
  const { file, args } = runtime.id === 'hermes' ? await hermesPython(shim) : shim;
  // 路径不能太长，Unix socket 只允许 100 个字符左右。
  const own = shortId(options.botId ?? '');
  const home = runtime.id === 'hermes' ? join(data, runtime.id, own) : join(data, runtime.id);
  await mkdir(home, { recursive: true });
  const rules = join(data, 'ask-first.json');
  // 每次都重写，改过的不算数。
  await writeFile(rules, JSON.stringify(ASK_FIRST));
  const {
    args: more,
    env,
    files = {},
    background,
  } = launch({
    home,
    rules,
    oldProviders: runtime.id === 'dsh' && !(await dshHasProvider(shim)),
    ...options,
  });
  for (const [name, content] of Object.entries(files)) {
    const target = join(home, name);
    // 另一个 Bot 可能正在读，内容没变就不动它。
    if ((await readFile(target, 'utf8').catch(() => null)) === content) continue;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  const direct = [process.env.NO_PROXY ?? process.env.no_proxy, '127.0.0.1']
    .filter(Boolean)
    .join(',');
  return {
    file,
    args: [...args, ...more],
    ...(background ? { background: { ...background, args: [...args, ...background.args] } } : {}),
    env: {
      ...process.env,
      PATH: directories.join(delimiter),
      // 设了代理的电脑上，本机地址也会被发给代理。
      NO_PROXY: direct,
      no_proxy: direct,
      ...located.env,
      ...env,
    },
  };
}
