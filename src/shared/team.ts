import type { Bee, Hive } from './hive';

/** 项目里的 Bot 怎样一起工作。 */
export const TEAM_MODES = {
  orchestrate: { label: '编排模式', hint: '负责人拆分工作、派给其他 Bot，再汇总结果。' },
  hive: { label: '蜂巢模式', hint: '所有 Bot 同时接到工作，自己认领，互相通信协作。' },
} as const;

export type TeamMode = keyof typeof TEAM_MODES;

/** 没有指定负责人，或负责人已被移除时，由第一个 Bot 负责。 */
export function leadOf(hive: Pick<Hive, 'bees' | 'leadId'>): Bee | undefined {
  return hive.bees.find((bee) => bee.id === hive.leadId) ?? hive.bees[0];
}
