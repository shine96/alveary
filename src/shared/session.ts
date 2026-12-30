export type SessionItem =
  | { id: string; kind: 'user' | 'agent' | 'error'; text: string }
  | {
      id: string;
      kind: 'tool';
      summary: string;
      state: 'running' | 'done' | 'failed' | 'denied';
    }
  | {
      id: string;
      kind: 'approval';
      summary: string;
      /** 触发询问的规则，给用户看的名字。 */
      rule: string;
      state: 'pending' | 'allowed' | 'denied';
    };

/** 你和一个 Bot 的对话。目前只保存在内存里。 */
export interface Session {
  hiveId: string;
  beeId: string;
  running: boolean;
  items: SessionItem[];
}
