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
  | { type: 'text'; text: string }
  | { type: 'tool-start'; callId: string; summary: string }
  | { type: 'tool-end'; callId: string; ok: boolean };

export type Verdict = 'allow' | 'ask' | 'deny';

/** Alveary 提供给 Bot 的协作工具，只在应用内部起作用，不需要用户批准。 */
export interface TeamTool {
  name: string;
  description: string;
  /** 参数名和说明，值都是字符串。 */
  input: Record<string, string>;
  run(input: Record<string, unknown>): Promise<string>;
}

export interface TurnOptions {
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
  /** 设置后经由 magpie 请求模型。 */
  gatewayUrl?: string;
  /** 上一轮 `session` 事件给出的 id。 */
  resume?: string;
  signal: AbortSignal;
  /** 每次用工具前都要先问它，包括只读操作。 */
  check(request: ToolRequest): Promise<Verdict>;
  /** `check` 返回 `ask` 时，等用户决定。 */
  ask(request: ToolRequest): Promise<boolean>;
}

export interface AgentDriver {
  readonly transport: RuntimeTransport;
  /** 执行一轮。正常结束就返回，出错时抛出能给用户看的 Error。 */
  runTurn(options: TurnOptions): AsyncIterable<AgentEvent>;
}
