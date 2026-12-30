import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';
import { findCommand, searchPath } from '../detect';
import type { Gateway } from '../driver';

interface LaunchContext {
  /** 应用给这个代理准备的文件夹。 */
  home: string;
  /** 要求每次用工具都先问的设置文件。 */
  rules: string;
  model?: string;
  gateway?: Gateway;
}

interface Launch {
  args: string[];
  env: Record<string, string>;
}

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
};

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
  options: { model?: string; gateway?: Gateway },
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
  const { args: more, env } = launch({ home, rules, ...options });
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
