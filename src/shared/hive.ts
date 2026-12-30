export type BeeStatus = 'running' | 'waiting' | 'idle' | 'failed';

/** 蜂巢里的一个工作角色。它由某个代理驱动，但不等于那个代理。 */
export interface Bee {
  id: string;
  name: string;
  role: string;
  status: BeeStatus;
  runtimeId: string;
  /** 一句话说明它此刻在做什么。 */
  activity: string;
}

/** Bot 之间的一条消息。`to` 也可以是 quorum 或 comb。 */
export interface WaggleMessage {
  id: string;
  from: string;
  to: string;
  at: string;
  text: string;
  needsUser?: boolean;
}

export interface QuorumDecision {
  title: string;
  agreed: number;
  total: number;
  note: string;
}

export interface Honey {
  title: string;
  sections: { title: string; status: string }[];
}

export interface Hive {
  id: string;
  name: string;
  bees: Bee[];
  waggle: WaggleMessage[];
  quorum?: QuorumDecision;
  honey?: Honey;
}
