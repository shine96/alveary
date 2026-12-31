import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  createSdkMcpServer,
  type HookCallback,
  query,
  type SDKUserMessage,
  tool,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  type AgentDriver,
  type Gateway,
  SessionLost,
  type TeamTool,
  type ToolRequest,
  type TurnOptions,
} from './driver';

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

/**
 * 打包后程序在 app.asar.unpacked 里，SDK 自己找到的 app.asar 路径不能执行。开发时让 SDK 自己找。
 * 热更新的代码不在应用里面，所以从应用的位置找，不能从当前文件找。
 */
function bundledExecutable(): string | undefined {
  const { platform, arch } = process;
  const name = platform === 'win32' ? 'claude.exe' : 'claude';
  if (!import.meta.url.includes('.asar')) return undefined;
  const path = createRequire(join(process.resourcesPath, 'app.asar', 'package.json')).resolve(
    `@anthropic-ai/claude-agent-sdk-${platform}-${arch}/${name}`,
  );
  return path.replace('app.asar', 'app.asar.unpacked');
}

/** 协作工具所在的 MCP 服务器。只有我们自己注册的工具会带这个前缀。 */
const TEAM_PREFIX = 'mcp__team__';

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
      if (tool.startsWith(TEAM_PREFIX)) return { callId, kind: 'internal', summary: '团队协作' };
      return { callId, kind: 'other', summary: `使用工具 ${tool}` };
  }
}

/** 用户 shell 里可能设过这些，会让 Claude Code 绕开转发服务，或者换成别的模型。 */
const PROVIDER_VARIABLES = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_VERTEX',
];

export function environment(
  gateway: Gateway | undefined,
  model: string | undefined,
  base: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  if (!gateway) return base;
  const env = { ...base };
  for (const name of PROVIDER_VARIABLES) env[name] = undefined;
  env.ANTHROPIC_BASE_URL = gateway.url;
  env.ANTHROPIC_AUTH_TOKEN = gateway.token;
  // 设了代理的电脑上，本机地址也会被发给代理。
  const direct = [base.NO_PROXY ?? base.no_proxy, '127.0.0.1'].filter(Boolean).join(',');
  env.NO_PROXY = direct;
  env.no_proxy = direct;
  // 起标题之类的小任务默认用 Haiku，别的厂商没有这个模型。
  for (const family of ['FABLE', 'OPUS', 'SONNET', 'HAIKU']) {
    env[`ANTHROPIC_DEFAULT_${family}_MODEL`] = model;
  }
  env.CLAUDE_CODE_SUBAGENT_MODEL = model;
  if (!gateway.official) {
    env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS = '1';
    // Claude Code 会把不认识的模型当成 100 万上下文，大多数模型没有这么长。
    env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '200000';
  }
  return env;
}

function teamServer(tools: TeamTool[]) {
  return createSdkMcpServer({
    name: 'team',
    tools: tools.map(({ name, description, input, run }) => {
      const shape = Object.fromEntries(
        Object.entries(input).map(([key, text]) => [key, z.string().describe(text)]),
      );
      return tool(
        name,
        description,
        shape,
        async (values) => ({ content: [{ type: 'text', text: await run(values) }] }),
        {
          // 不延后加载，否则模型要先搜索才看得到。
          alwaysLoad: true,
          // 协作工具本身不改任何东西。不标的话，同时派出的几件工作会一件件排队做。
          annotations: { readOnlyHint: true },
        },
      );
    }),
  });
}

function userMessage({ prompt, images }: TurnOptions): SDKUserMessage {
  // 开头的斜杠会被 Claude Code 当成内置命令。
  const text = prompt.startsWith('/') ? `用户说：${prompt}` : prompt;
  return {
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [
        ...images.map(({ mediaType, data }) => ({
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: mediaType, data },
        })),
        { type: 'text', text },
      ],
    },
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
          ...(verdict === 'deny' ? { permissionDecisionReason: '项目的规则禁止这个操作' } : {}),
        },
      };
    };

    // 确认操作和协作工具都要靠输入流回话，所以拿到结果之前不能让它结束。
    const finished = Promise.withResolvers<void>();
    async function* input() {
      yield userMessage(options);
      await finished.promise;
    }

    const names = new Set<string>();
    let thinking = false;
    let writing = '';
    /** 已经逐段发过，收到完整内容时不再发一遍。 */
    let streamed = false;
    try {
      const executable = bundledExecutable();
      const messages = query({
        prompt: input(),
        options: {
          cwd: options.cwd,
          abortController,
          ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
          env: environment(options.gateway, options.model),
          tools: TOOLS,
          permissionMode: 'default',
          // 不读取用户和项目的 Claude 设置：里面的放行规则和 hooks 会绕过项目规则。
          settingSources: [],
          systemPrompt: {
            type: 'preset',
            preset: 'claude_code',
            append: options.instructions,
            // 默认会一直沿用对话开始时的说明，中途改职责、记忆或协作模式就不起作用。
            snapshot: false,
          },
          ...(options.tools.length > 0 ? { mcpServers: { team: teamServer(options.tools) } } : {}),
          // 默认不返回思考内容。旧模型不支持 adaptive，Claude Code 会自己换成合适的参数。
          thinking: { type: 'adaptive', display: 'summarized' },
          includePartialMessages: true,
          ...(options.effort ? { effort: options.effort } : {}),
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
        } else if (message.type === 'stream_event') {
          const { event } = message;
          if (event.type === 'content_block_start') writing = '';
          if (event.type === 'content_block_start' && event.content_block.type === 'thinking') {
            thinking = true;
            // 和前一段思考隔开。
            yield { type: 'thinking', text: '\n\n' };
          } else if (
            event.type === 'content_block_delta' &&
            event.delta.type === 'thinking_delta'
          ) {
            streamed = true;
            yield { type: 'thinking', text: event.delta.thinking };
          } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            // 连接中断重试时会从头再写，所以每次都给全部内容，不给增量。
            writing += event.delta.text;
            if (writing.trim()) yield { type: 'writing', text: writing };
          } else if (event.type === 'content_block_stop' && thinking) {
            thinking = false;
            yield { type: 'thinking-end' };
          }
        } else if (message.type === 'assistant') {
          if (message.error) continue;
          for (const block of message.message.content) {
            if (block.type === 'thinking') {
              if (!streamed && block.thinking) {
                yield { type: 'thinking', text: block.thinking };
                yield { type: 'thinking-end' };
              }
              streamed = false;
            }
            if (block.type === 'text' && block.text.trim())
              yield { type: 'text', text: block.text };
            // 协作工具由会话层显示成 Bot 之间的消息。
            if (block.type === 'tool_use' && !block.name.startsWith(TEAM_PREFIX)) {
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
        } else if (message.type === 'result') {
          finished.resolve();
          if (!message.is_error) continue;
          const reason = message.subtype === 'success' ? message.result : message.errors.join('\n');
          // Claude Code 默认 30 天后清理自己的会话记录。
          if (options.resume && reason.includes('No conversation found')) {
            throw new SessionLost(reason);
          }
          throw new Error(reason);
        }
      }
    } finally {
      finished.resolve();
      options.signal.removeEventListener('abort', abort);
      abortController.abort();
    }
  },
};
