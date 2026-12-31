import type { RuntimeTransport } from '@shared/agents';
import type { Effort, ImageInput } from '@shared/session';

/** 代理想做的一件事，已经从各家的工具格式翻译过来。 */
export interface ToolRequest {
  callId: string;
  kind: 'read' | 'write' | 'edit' | 'command' | 'network' | 'internal' | 'other';
  /** 给用户看的一句话，必须包含完整的命令或路径。 */
  summary: string;
  path?: string;
  command?: string;
}

/** 各种接入方式都要翻译成这组事件，会话和界面只认它。 */
export type AgentEvent =
  /** 代理自己的会话 id，下一轮用它接着说。 */
  | { type: 'session'; id: string }
  /** 一段写完的回答。 */
  | { type: 'text'; text: string }
  /** 正在写的这一段，`text` 是到目前为止的全部内容。写完后还会有一个 `text`。 */
  | { type: 'writing'; text: string }
  /** 新增的一段思考内容，接在前一段后面。 */
  | { type: 'thinking'; text: string }
  | { type: 'thinking-end' }
  | { type: 'tool-start'; callId: string; summary: string }
  | { type: 'tool-end'; callId: string; ok: boolean };

/** `resume` 指的会话已经不在了。会话层会重新开始，并带上之前的对话。 */
export class SessionLost extends Error {}

export type Verdict = 'allow' | 'ask' | 'deny';

/** Alveary 提供给 Bot 的协作工具，只在应用内部起作用，不需要用户批准。 */
export interface TeamTool {
  name: string;
  description: string;
  /** 参数名和说明，值都是字符串。 */
  input: Record<string, string>;
  run(input: Record<string, unknown>): Promise<string>;
}

/** 应用内的模型转发服务。代理只拿到一次性令牌，接触不到真实密钥。 */
export interface Gateway {
  url: string;
  token: string;
  /** 背后是 Anthropic 自己的接口，不需要为兼容做取舍。 */
  official: boolean;
}

export interface TurnOptions {
  /** `RUNTIMES` 里的 id。一种接入方式可能对应几个代理。 */
  runtimeId: string;
  /** 同一个 Bot 不会同时执行两轮。 */
  botId: string;
  prompt: string;
  images: ImageInput[];
  tools: TeamTool[];
  /** 思考程度。省略时用模型的默认值，模型不支持时由代理忽略。 */
  effort?: Effort;
  cwd: string;
  /** Bot 的角色、职责和它能用的记忆。 */
  instructions: string;
  /** 省略时使用代理自己的默认模型。 */
  model?: string;
  /** 设置后经由它请求模型。省略时用代理自己的登录账号。 */
  gateway?: Gateway;
  /** 上一轮 `session` 事件给出的 id。 */
  resume?: string;
  signal: AbortSignal;
  /** 每次用工具前都要先问它，包括只读操作。 */
  check(request: ToolRequest): Promise<Verdict>;
  /** `check` 返回 `ask` 时，等用户决定。 */
  ask(request: ToolRequest): Promise<boolean>;
  /**
   * 代理没有问就做完了一件事。规则本来就允许时返回 `true`，否则驱动必须立刻停下。
   * 能在执行前拦住的，不要用它。
   */
  report(request: ToolRequest): Promise<boolean>;
}

export interface AgentDriver {
  readonly transport: RuntimeTransport;
  /** 执行一轮。正常结束就返回，出错时抛出能给用户看的 Error。 */
  runTurn(options: TurnOptions): AsyncIterable<AgentEvent>;
}
