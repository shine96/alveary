import { createRequire } from 'node:module';
import { type HookCallback, query } from '@anthropic-ai/claude-agent-sdk';
import type { AgentDriver, ToolRequest, TurnOptions } from './driver';

/** 只开放能翻译成 ToolRequest 的工具。增加工具时要同时改 `toRequest`。 */
const TOOLS = [
  'Read',
  'Glob',
  'Grep',
  'Write',
  'Edit',
  'Bash',
  'WebFetch',
  'WebSearch',
  'TodoWrite',
];

/** 打包后程序在 app.asar.unpacked 里，SDK 自己找到的 app.asar 路径不能执行。开发时让 SDK 自己找。 */
function bundledExecutable(): string | undefined {
  const { platform, arch } = process;
  const name = platform === 'win32' ? 'claude.exe' : 'claude';
  const path = createRequire(import.meta.url).resolve(
    `@anthropic-ai/claude-agent-sdk-${platform}-${arch}/${name}`,
  );
  const unpacked = path.replace('app.asar', 'app.asar.unpacked');
  return unpacked === path ? undefined : unpacked;
}

export function toRequest(callId: string, tool: string, raw: unknown): ToolRequest {
  const input = (raw ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof input[key] === 'string' ? input[key] : undefined);
  const withPath = (
    kind: ToolRequest['kind'],
    verb: string,
    path: string | undefined,
    extra = '',
  ): ToolRequest => ({
    callId,
    kind,
    summary: `${verb} ${path ?? '项目文件夹'}${extra}`,
    ...(path ? { path } : {}),
  });

  switch (tool) {
    case 'Read':
      return withPath('read', '读取', text('file_path'));
    case 'Glob': {
      const pattern = text('pattern') ?? '';
      // 绝对路径的通配符能绕过 path 参数，按它的固定前缀判断。
      const path = /^([/\\~]|[a-z]:)/i.test(pattern)
        ? pattern.replace(/[*?[{].*$/, '')
        : text('path');
      return withPath('read', '查找文件', path, `：${pattern}`);
    }
    case 'Grep':
      return withPath('read', '搜索内容', text('path'), `：${text('pattern') ?? ''}`);
    case 'Write':
      return withPath('write', '写入', text('file_path'));
    case 'Edit':
      return withPath('edit', '修改', text('file_path'));
    case 'Bash': {
      const command = text('command') ?? '';
      return { callId, kind: 'command', summary: command, command };
    }
    case 'WebFetch':
      return { callId, kind: 'network', summary: `访问 ${text('url') ?? ''}` };
    case 'WebSearch':
      return { callId, kind: 'network', summary: `搜索网页：${text('query') ?? ''}` };
    case 'TodoWrite':
      return { callId, kind: 'internal', summary: '更新待办' };
    default:
      return { callId, kind: 'other', summary: `使用工具 ${tool}` };
  }
}

function environment(gatewayUrl: string | undefined): Record<string, string | undefined> {
  if (!gatewayUrl) return process.env;
  return {
    ...process.env,
    ANTHROPIC_BASE_URL: gatewayUrl,
    // magpie 在本机接受任意值。清掉真实密钥，别把它发给网关。
    ANTHROPIC_AUTH_TOKEN: 'magpie',
    ANTHROPIC_API_KEY: undefined,
  };
}

export const claudeCodeDriver: AgentDriver = {
  transport: 'claude-agent-sdk',

  async *runTurn(options: TurnOptions) {
    const abortController = new AbortController();
    const abort = () => abortController.abort();
    options.signal.addEventListener('abort', abort, { once: true });
    if (options.signal.aborted) abort();

    // canUseTool 不会收到 SDK 自动放行的只读操作，所以规则在 PreToolUse 里判断。
    const beforeTool: HookCallback = async (input, callId) => {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const request = toRequest(callId ?? input.tool_use_id, input.tool_name, input.tool_input);
      const verdict = await options.check(request);
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: verdict,
          ...(verdict === 'deny' ? { permissionDecisionReason: '蜂巢的规则禁止这个操作' } : {}),
        },
      };
    };

    const names = new Set<string>();
    try {
      const executable = bundledExecutable();
      const messages = query({
        prompt: options.prompt,
        options: {
          cwd: options.cwd,
          abortController,
          ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
          env: environment(options.gatewayUrl),
          tools: TOOLS,
          permissionMode: 'default',
          // 不读取用户和项目的 Claude 设置：里面的放行规则和 hooks 会绕过蜂巢规则。
          settingSources: [],
          systemPrompt: { type: 'preset', preset: 'claude_code', append: options.instructions },
          ...(options.model ? { model: options.model } : {}),
          ...(options.resume ? { resume: options.resume } : {}),
          hooks: { PreToolUse: [{ hooks: [beforeTool] }] },
          canUseTool: async (tool, input, { toolUseID }) =>
            (await options.ask(toRequest(toolUseID, tool, input)))
              ? { behavior: 'allow', updatedInput: input }
              : { behavior: 'deny', message: '用户拒绝了这个操作' },
        },
      });

      for await (const message of messages) {
        if (message.type === 'system' && message.subtype === 'init') {
          yield { type: 'session', id: message.session_id };
        } else if (message.type === 'assistant') {
          if (message.error) continue;
          for (const block of message.message.content) {
            if (block.type === 'text' && block.text.trim())
              yield { type: 'text', text: block.text };
            if (block.type === 'tool_use') {
              names.add(block.id);
              const { summary } = toRequest(block.id, block.name, block.input);
              yield { type: 'tool-start', callId: block.id, summary };
            }
          }
        } else if (message.type === 'user' && Array.isArray(message.message.content)) {
          for (const block of message.message.content) {
            if (block.type === 'tool_result' && names.has(block.tool_use_id)) {
              yield { type: 'tool-end', callId: block.tool_use_id, ok: !block.is_error };
            }
          }
        } else if (message.type === 'result' && message.is_error) {
          throw new Error(
            message.subtype === 'success' ? message.result : message.errors.join('\n'),
          );
        }
      }
    } finally {
      options.signal.removeEventListener('abort', abort);
      abortController.abort();
    }
  },
};
