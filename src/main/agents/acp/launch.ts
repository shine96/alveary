import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';
import { findCommand, searchPath } from '../detect';
import type { Gateway } from '../driver';
import { DSH_PLUGIN, type Gate, HERMES_PLUGIN } from './gate';

interface LaunchContext {
  /** 应用给这个代理准备的文件夹。 */
  home: string;
  /** 要求每次用工具都先问的设置文件。 */
  rules: string;
  model?: string;
  gateway?: Gateway;
  gate?: Pick<Gate, 'url' | 'token'>;
}

interface Launch {
  args: string[];
  env: Record<string, string>;
  /** 启动前写进 `home` 的文件。几个 Bot 会同时启动，所以内容固定，会变的放在环境变量里。 */
  files?: Record<string, string>;
}

const gateEnv = ({ gate, gateway, model }: LaunchContext): Record<string, string> => ({
  ...(gate ? { ALVEARY_GATE_URL: gate.url, ALVEARY_GATE_TOKEN: gate.token } : {}),
  ...(gateway && model
    ? {
        ALVEARY_MODEL: model,
        ALVEARY_MODEL_URL: gateway.url,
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

- id: acp
  config:
    provider: alveary
    model: !!js process.env.ALVEARY_MODEL
`;

/** Hermes 会把 `${名字}` 换成环境变量。 */
const fromEnv = (name: string) => `$\{${name}}`;
const HERMES_CONFIG = {
  model: { provider: 'custom:alveary', default: fromEnv('ALVEARY_MODEL') },
  providers: {
    alveary: {
      api: fromEnv('ALVEARY_MODEL_URL'),
      key_env: 'ALVEARY_MODEL_TOKEN',
      transport: 'anthropic_messages',
      default_model: fromEnv('ALVEARY_MODEL'),
    },
  },
  // 用户可能过很久才回来决定。
  approvals: { mode: 'manual', timeout: 24 * 60 * 60 },
  plugins: { enabled: ['alveary-gate'], hook_callback_timeout: 0 },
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
        'model.patch.yml': DSH_GATE + DSH_MODEL,
      },
    };
  },
  // https://hermes-agent.nousresearch.com/docs/user-guide/features/acp
  // 插件只能装在它的数据目录里。为了不改用户自己的设置，给它单独一个。
  hermes: (context) => ({
    args: ['acp'],
    env: { ...gateEnv(context), HERMES_HOME: context.home },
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

export interface Command {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

export async function prepare(
  runtime: { id: string; name: string; command: string },
  data: string,
  options: Pick<LaunchContext, 'model' | 'gateway' | 'gate'>,
): Promise<Command> {
  const launch = LAUNCH[runtime.id];
  if (!launch) throw new Error(`${runtime.name} 还没有接入`);
  const directories = searchPath();
  const path = await findCommand(runtime.command, directories);
  if (!path) {
    throw new Error(`这台电脑上没找到 ${runtime.name}，安装方法在“设置 → 代理”里`);
  }
  const { file, args } = await resolveShim(path, directories);
  const home = join(data, runtime.id);
  await mkdir(home, { recursive: true });
  const rules = join(data, 'ask-first.json');
  // 每次都重写，改过的不算数。
  await writeFile(rules, JSON.stringify(ASK_FIRST));
  const { args: more, env, files = {} } = launch({ home, rules, ...options });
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
    env: {
      ...process.env,
      PATH: directories.join(delimiter),
      // 设了代理的电脑上，本机地址也会被发给代理。
      NO_PROXY: direct,
      no_proxy: direct,
      ...env,
    },
  };
}
