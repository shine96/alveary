import type { RuntimeTransport } from '@shared/agents';

/** 四种接入方式都要翻译成这组事件，界面和治理层只认它。 */
export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool-start'; callId: string; name: string; input: unknown }
  | { type: 'tool-end'; callId: string; ok: boolean; output?: string }
  | { type: 'approval-request'; request: ApprovalRequest }
  | { type: 'turn-end'; reason: 'completed' | 'cancelled' | 'failed'; message?: string };

export interface ApprovalRequest {
  id: string;
  kind: 'command' | 'file-change' | 'network' | 'other';
  summary: string;
  detail?: string;
}

export type ApprovalDecision = 'allow-once' | 'allow-session' | 'deny';

export interface SessionOptions {
  cwd: string;
  /** 省略时使用代理自己的默认模型。 */
  model?: string;
  /** 设置后让代理经由 magpie 请求模型。 */
  gatewayUrl?: string;
}

export interface AgentSession {
  readonly id: string;
  /** 发出一条消息，并持续产出事件直到本轮结束。 */
  prompt(text: string): AsyncIterable<AgentEvent>;
  resolveApproval(requestId: string, decision: ApprovalDecision): Promise<void>;
  cancel(): Promise<void>;
  dispose(): Promise<void>;
}

export interface AgentDriver {
  readonly transport: RuntimeTransport;
  startSession(options: SessionOptions): Promise<AgentSession>;
}
