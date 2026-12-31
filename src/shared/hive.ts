import { z } from 'zod';
import { ACCESS_LEVELS } from './access';
import { RUNTIMES } from './agents';
import { isLevelAllowed, RULE_IDS, RULE_LEVELS, type RuleId, type Rules } from './rules';
import { EFFORTS } from './session';
import { SOUL_MAX } from './soul';

/*
 * 蜂巢的数据模型。这里引入了 zod，所以界面代码只能 `import type`，
 * 需要在界面里用的常量放到别的 shared 文件。
 */
const id = z.string().min(1).max(64);
const timestamp = z.iso.datetime();
const line = (max: number) => z.string().trim().min(1).max(max);
const paragraph = (max: number) => z.string().trim().max(max);

export const beeIcon = z.enum([
  'chart',
  'compass',
  'shield',
  'cube',
  'search',
  'pen',
  'chat',
  'code',
  'bulb',
  'book',
  'star',
  'flag',
]);
const runtimeId = z.string().refine((value) => RUNTIMES.some((runtime) => runtime.id === value));

const beeProfile = {
  name: line(40),
  /** 角色定义。以 SOUL.md 为准，这里是最近一次读到的内容。 */
  instructions: paragraph(SOUL_MAX),
  icon: beeIcon,
  runtimeId,
  /** 空字符串表示用代理自己的默认模型。 */
  model: paragraph(260),
  /** 省略时用模型的默认值。 */
  effort: z.enum(EFFORTS).optional(),
};

/** 用户建立的 Bot，不属于某个项目。它由某个代理驱动，但不等于那个代理。 */
const bot = z.object({
  id,
  ...beeProfile,
  /** 从角色定义里取的一句话，用来显示。 */
  role: line(40),
  /** 直接和它对话时的权限，用 `accessOf` 读取。项目里的记在项目上。 */
  access: z.enum(ACCESS_LEVELS).optional(),
});

/** 加入项目的 Bot。资料和 `bots` 里的保持一致，状态各个项目分开记。 */
const bee = bot.omit({ access: true }).extend({
  status: z.enum(['running', 'waiting', 'idle', 'failed']),
  /** 一句话说明它此刻在做什么。 */
  activity: z.string(),
  /** 正在等用户处理的决策。 */
  waitingFor: id.optional(),
});

const message = z.object({
  id,
  /** Bot 的 id，或 `user`。 */
  from: id,
  /** Bot 的 id，或 `hive`、`quorum`、`comb`。 */
  to: id,
  at: timestamp,
  kind: z.enum(['handoff', 'conclusion', 'ask', 'note']),
  text: line(4000),
  basis: z.string().optional(),
  decisionId: id.optional(),
});

const memoryContent = {
  kind: z.enum(['fact', 'rule', 'decision', 'file']),
  title: line(120),
  body: paragraph(4000),
  source: paragraph(200),
  /** `hive` 表示整个蜂巢，否则是 Bot 的 id。 */
  scope: id,
};

const memory = z.object({
  id,
  ...memoryContent,
  author: id,
  at: timestamp,
  enabled: z.boolean(),
});

const vote = z.object({
  beeId: id,
  choice: z.enum(['agree', 'disagree', 'pending']),
  reason: z.string(),
});

const ruling = z.object({
  choice: z.enum(['approved', 'rejected']),
  /** 附加条件或说明。 */
  note: paragraph(500),
  at: timestamp,
});

const decision = z.object({
  id,
  title: line(120),
  detail: paragraph(2000),
  at: timestamp,
  /** 涉及合规、花钱或对外发送，Bot 同意了也要用户批准。 */
  needsUser: z.boolean(),
  votes: z.array(vote),
  ruling: ruling.optional(),
});

const rules = z
  .record(z.enum(RULE_IDS), z.enum(RULE_LEVELS))
  .refine((value) => RULE_IDS.every((rule) => isLevelAllowed(rule, value[rule])));

const hive = z.object({
  id,
  name: line(60),
  goal: paragraph(1000),
  /** Bot 能读写的项目文件夹。 */
  folder: z.string().optional(),
  paused: z.boolean(),
  /** 旧数据没有这两项。 */
  mode: z.enum(['orchestrate', 'hive']).default('orchestrate'),
  /** 编排模式的负责人，用 `leadOf` 读取。 */
  leadId: id.optional(),
  at: timestamp,
  bees: z.array(bee),
  waggle: z.array(message),
  memories: z.array(memory),
  decisions: z.array(decision),
  rules,
  /** 每段对话的权限，键是 `threadId`。用 `accessOf` 读取，没有就按规则。 */
  access: z.record(id, z.enum(ACCESS_LEVELS)).optional(),
});

export const hiveFile = z.object({
  version: z.literal(1),
  /** 0.0.0007 及以前可以添加示例项目，读取时去掉。 */
  hives: z
    .array(hive.extend({ sample: z.boolean().optional() }))
    .transform((hives) => hives.filter((one) => !one.sample).map(({ sample, ...rest }) => rest)),
  /** 0.0.0006 以前 Bot 只存在项目里，没有这一项。 */
  bots: z.array(bot).optional(),
});

export type BeeIcon = z.infer<typeof beeIcon>;
export type Bot = z.infer<typeof bot>;
export type Bee = z.infer<typeof bee>;
export type BeeStatus = Bee['status'];
export type BeeProfile = Pick<Bee, keyof typeof beeProfile>;
export type WaggleMessage = z.infer<typeof message>;
export type Memory = z.infer<typeof memory>;
export type MemoryContent = Pick<Memory, keyof typeof memoryContent>;
export type Decision = z.infer<typeof decision>;
export type Hive = Omit<z.infer<typeof hive>, 'rules'> & { rules: Rules };

const on = { hiveId: id };

/** 用户保存时必须写角色定义。 */
const beeInput = z.object({ ...beeProfile, instructions: line(SOUL_MAX) });

/** 用户能对蜂巢做的全部改动。界面发来，主进程校验后执行。 */
export const hiveAction = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hive.create'),
    name: line(60),
    folder: z.string().min(1),
  }),
  z.object({ type: z.literal('hive.update'), ...on, name: line(60), goal: paragraph(1000) }),
  z.object({ type: z.literal('hive.remove'), ...on }),
  z.object({ type: z.literal('hive.setPaused'), ...on, paused: z.boolean() }),
  z.object({
    type: z.literal('hive.setMode'),
    ...on,
    mode: z.enum(['orchestrate', 'hive']),
  }),
  z.object({ type: z.literal('hive.setLead'), ...on, beeId: id }),
  /** 决定哪些 Bot 在这个项目里干活。 */
  z.object({ type: z.literal('hive.setBees'), ...on, beeIds: z.array(id).max(100) }),
  z.object({ type: z.literal('bot.create'), profile: beeInput }),
  z.object({ type: z.literal('bot.update'), botId: id, profile: beeInput }),
  z.object({ type: z.literal('bot.remove'), botId: id }),
  z.object({ type: z.literal('waggle.post'), ...on, to: id, text: line(4000) }),
  z.object({ type: z.literal('memory.add'), ...on, content: z.object(memoryContent) }),
  z.object({
    type: z.literal('memory.update'),
    ...on,
    memoryId: id,
    content: z.object(memoryContent),
  }),
  z.object({
    type: z.literal('memory.setEnabled'),
    ...on,
    memoryId: id,
    enabled: z.boolean(),
  }),
  z.object({ type: z.literal('memory.remove'), ...on, memoryId: id }),
  z.object({
    type: z.literal('decision.propose'),
    ...on,
    title: line(120),
    detail: paragraph(2000),
    needsUser: z.boolean(),
  }),
  z.object({
    type: z.literal('decision.rule'),
    ...on,
    decisionId: id,
    choice: z.enum(['approved', 'rejected']),
    note: paragraph(500),
  }),
  z.object({ type: z.literal('decision.reopen'), ...on, decisionId: id }),
  z.object({
    type: z.literal('rule.set'),
    ...on,
    rule: z.enum(RULE_IDS),
    level: z.enum(RULE_LEVELS),
  }),
  /** 设置一段对话的权限。`hiveId` 和 `threadId` 都是 Bot id 时，是直接和它的对话。 */
  z.object({
    type: z.literal('access.set'),
    ...on,
    threadId: id,
    access: z.enum(ACCESS_LEVELS),
  }),
]);

export type HiveAction = z.infer<typeof hiveAction>;
export type { RuleId };
