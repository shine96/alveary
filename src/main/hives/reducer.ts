import { ACCESS } from '@shared/access';
import type { Bee, Bot, Hive, HiveAction } from '@shared/hive';
import { defaultRules, isLevelAllowed, LEVEL_LABEL, RULES } from '@shared/rules';
import { summarizeSoul } from '@shared/soul';
import { TEAM_MODES } from '@shared/team';

/** 可以直接给用户看的失败原因。 */
export class HiveError extends Error {}

export interface ReducerContext {
  now: string;
  newId(): string;
}

export interface HiveData {
  hives: Hive[];
  bots: Bot[];
}

export interface Reduction extends HiveData {
  /** 改动的项目或 Bot。 */
  id: string;
  /** 写进审计记录的一句话。 */
  audit: string;
  /** 记到哪些项目的审计里。 */
  auditTo: string[];
}

/** 不属于任何项目的 Bot 改动，审计记在这个 id 下。 */
const BOTS_AUDIT = 'bots';

type HiveScoped = Exclude<
  HiveAction,
  { type: 'hive.create' | 'hive.remove' | 'access.set' | `bot.${string}` }
>;

function find<Item extends { id: string }>(items: Item[], id: string, what: string): Item {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) throw new HiveError(`找不到这${what}，它可能已经被删除`);
  return item;
}

function replace<Item extends { id: string }>(
  items: Item[],
  id: string,
  change: Partial<Item>,
): Item[] {
  return items.map((item) => (item.id === id ? { ...item, ...change } : item));
}

function assertScope(hive: Hive, scope: string): void {
  if (scope !== 'hive') find(hive.bees, scope, '个 Bot');
}

/** 执行一项改动。纯函数：不读时钟、不碰磁盘，返回新的数据和审计说明。 */
export function reduce(data: HiveData, action: HiveAction, context: ReducerContext): Reduction {
  const { hives, bots } = data;
  const { now, newId } = context;
  const done = (id: string, audit: string, change: Partial<HiveData>): Reduction => ({
    ...data,
    ...change,
    id,
    audit,
    auditTo: [id],
  });
  switch (action.type) {
    case 'hive.create': {
      const hive: Hive = {
        id: newId(),
        name: action.name,
        goal: '',
        folder: action.folder,
        paused: false,
        mode: 'orchestrate',
        at: now,
        bees: [],
        waggle: [],
        memories: [],
        decisions: [],
        rules: defaultRules(),
      };
      return done(hive.id, `创建项目“${hive.name}”`, { hives: [...hives, hive] });
    }
    case 'hive.remove': {
      const hive = find(hives, action.hiveId, '个项目');
      return done(hive.id, `删除项目“${hive.name}”`, {
        hives: hives.filter((candidate) => candidate !== hive),
      });
    }
    case 'bot.create':
    case 'bot.update': {
      const { profile } = action;
      const role = summarizeSoul(profile.instructions);
      if (!role) throw new HiveError('描述里没有文字');
      const botId = action.type === 'bot.update' ? action.botId : undefined;
      if (bots.some((bot) => bot.name === profile.name && bot.id !== botId)) {
        throw new HiveError(`已经有一个叫“${profile.name}”的 Bot`);
      }
      if (!botId) {
        const bot: Bot = { ...profile, role, id: newId() };
        const audit = `新建 Bot“${bot.name}”`;
        return { ...done(bot.id, audit, { bots: [...bots, bot] }), auditTo: [BOTS_AUDIT] };
      }
      find(bots, botId, '个 Bot');
      // 改回默认时没有 effort，要写明，否则会留下原来的值。
      const change = { ...profile, effort: profile.effort, role };
      return {
        ...done(botId, `修改 Bot“${profile.name}”`, {
          bots: replace(bots, botId, change),
          hives: updateMember(hives, botId, change),
        }),
        auditTo: [BOTS_AUDIT, ...hivesWith(hives, botId)],
      };
    }
    case 'bot.remove': {
      const bot = find(bots, action.botId, '个 Bot');
      return {
        ...done(bot.id, `删除 Bot“${bot.name}”`, {
          bots: bots.filter((candidate) => candidate !== bot),
          hives: hives.map((hive) => ({
            ...hive,
            ...withBees(
              hive,
              hive.bees.filter((bee) => bee.id !== bot.id),
            ),
          })),
        }),
        auditTo: [BOTS_AUDIT, ...hivesWith(hives, bot.id)],
      };
    }
    case 'access.set': {
      const { hiveId, threadId, access } = action;
      const audit = (name: string) => `把和“${name}”对话的权限设为“${ACCESS[access].label}”`;
      const bot = bots.find((candidate) => candidate.id === hiveId);
      if (bot) {
        if (threadId !== bot.id) throw new HiveError('找不到这段对话');
        return done(bot.id, audit(bot.name), { bots: replace(bots, bot.id, { access }) });
      }
      const hive = find(hives, hiveId, '个项目');
      const name = threadId === hive.id ? '整个团队' : find(hive.bees, threadId, '个 Bot').name;
      const change = { access: { ...hive.access, [threadId]: access } };
      return done(hive.id, audit(name), { hives: replace(hives, hive.id, change) });
    }
    default: {
      const hive = find(hives, action.hiveId, '个项目');
      const { change, audit } = reduceHive(hive, bots, action, context);
      return done(hive.id, audit, { hives: replace(hives, hive.id, change) });
    }
  }
}

const hivesWith = (hives: Hive[], botId: string): string[] =>
  hives.filter((hive) => hive.bees.some((bee) => bee.id === botId)).map((hive) => hive.id);

/** 把 Bot 的新资料同步到它所在的每个项目。 */
export function updateMember(hives: Hive[], botId: string, change: Partial<Bot>): Hive[] {
  return hives.map((hive) => ({ ...hive, bees: replace<Bee>(hive.bees, botId, change) }));
}

/** 换成新的成员，并清理离开的 Bot 留下的事项。 */
function withBees(
  hive: Hive,
  bees: Bee[],
): Pick<Hive, 'bees' | 'decisions' | 'memories' | 'access'> {
  const left = new Set(hive.bees.map((bee) => bee.id));
  for (const bee of bees) left.delete(bee.id);
  return {
    bees,
    // 重新加入后从默认权限开始，不能悄悄恢复成完全访问。
    access: Object.fromEntries(
      Object.entries(hive.access ?? {}).filter(([threadId]) => !left.has(threadId)),
    ),
    // 已投的票保留，没投的不再等它。
    decisions: hive.decisions.map((decision) => ({
      ...decision,
      votes: decision.votes.filter((vote) => !left.has(vote.beeId) || vote.choice !== 'pending'),
    })),
    // 只给它用的记忆停用，用户可以改范围后再启用。
    memories: hive.memories.map((memory) =>
      left.has(memory.scope) ? { ...memory, enabled: false } : memory,
    ),
  };
}

function reduceHive(
  hive: Hive,
  bots: Bot[],
  action: HiveScoped,
  { now, newId }: ReducerContext,
): { change: Partial<Hive>; audit: string } {
  switch (action.type) {
    case 'hive.update':
      return {
        change: { name: action.name, goal: action.goal },
        audit: `修改项目信息，名称为“${action.name}”`,
      };
    case 'hive.setPaused':
      return {
        change: { paused: action.paused },
        audit: action.paused ? '停下所有 Bot' : '恢复所有 Bot',
      };
    case 'hive.setMode':
      return {
        change: { mode: action.mode },
        audit: `改用${TEAM_MODES[action.mode].label}`,
      };
    case 'hive.setLead': {
      const lead = find(hive.bees, action.beeId, '个 Bot');
      return { change: { leadId: lead.id }, audit: `让“${lead.name}”当负责人` };
    }

    case 'hive.setBees': {
      const bees = [...new Set(action.beeIds)].map((beeId): Bee => {
        const member = hive.bees.find((bee) => bee.id === beeId);
        if (member) return member;
        const { access, ...bot } = find(bots, beeId, '个 Bot');
        return { ...bot, status: 'idle', activity: '还没有接到工作' };
      });
      const names = bees.map((bee) => bee.name).join('、');
      return {
        change: withBees(hive, bees),
        audit: names ? `项目成员改为：${names}` : '移出全部 Bot',
      };
    }

    case 'waggle.post': {
      assertScope(hive, action.to);
      const { to, text } = action;
      return {
        change: {
          waggle: [...hive.waggle, { id: newId(), from: 'user', to, at: now, kind: 'note', text }],
        },
        audit: '在 Waggle 发了一条消息',
      };
    }

    case 'memory.add': {
      assertScope(hive, action.content.scope);
      const memory = { ...action.content, id: newId(), author: 'user', at: now, enabled: true };
      return {
        change: { memories: [...hive.memories, memory] },
        audit: `添加记忆“${memory.title}”`,
      };
    }
    case 'memory.update':
      find(hive.memories, action.memoryId, '条记忆');
      assertScope(hive, action.content.scope);
      return {
        change: { memories: replace(hive.memories, action.memoryId, action.content) },
        audit: `修改记忆“${action.content.title}”`,
      };
    case 'memory.setEnabled': {
      const memory = find(hive.memories, action.memoryId, '条记忆');
      if (action.enabled) assertScope(hive, memory.scope);
      return {
        change: { memories: replace(hive.memories, memory.id, { enabled: action.enabled }) },
        audit: `${action.enabled ? '启用' : '停用'}记忆“${memory.title}”`,
      };
    }
    case 'memory.remove': {
      const memory = find(hive.memories, action.memoryId, '条记忆');
      return {
        change: { memories: hive.memories.filter((candidate) => candidate !== memory) },
        audit: `删除记忆“${memory.title}”`,
      };
    }

    case 'decision.propose': {
      const { title, detail, needsUser } = action;
      const votes = hive.bees.map((bee) => ({
        beeId: bee.id,
        choice: 'pending' as const,
        reason: '',
      }));
      return {
        change: {
          decisions: [{ id: newId(), title, detail, at: now, needsUser, votes }, ...hive.decisions],
        },
        audit: `发起决策“${title}”`,
      };
    }
    case 'decision.rule': {
      const decision = find(hive.decisions, action.decisionId, '项决策');
      const { choice, note } = action;
      return {
        change: {
          decisions: replace(hive.decisions, decision.id, { ruling: { choice, note, at: now } }),
          bees: hive.bees.map((bee) =>
            bee.waitingFor === decision.id
              ? { ...bee, status: 'idle' as const, activity: '已收到你的决定' }
              : bee,
          ),
        },
        audit: `${choice === 'approved' ? '批准' : '否决'}决策“${decision.title}”${note ? `：${note}` : ''}`,
      };
    }
    case 'decision.reopen': {
      const decision = find(hive.decisions, action.decisionId, '项决策');
      return {
        change: {
          decisions: replace(hive.decisions, decision.id, { ruling: undefined }),
          bees: hive.bees.map((bee) =>
            bee.waitingFor === decision.id
              ? { ...bee, status: 'waiting' as const, activity: `在等你决定：${decision.title}` }
              : bee,
          ),
        },
        audit: `撤回对决策“${decision.title}”的决定`,
      };
    }

    case 'rule.set': {
      const { rule, level } = action;
      if (!isLevelAllowed(rule, level)) {
        throw new HiveError(`“${RULES[rule].label}”不能设为“${LEVEL_LABEL[level]}”`);
      }
      return {
        change: { rules: { ...hive.rules, [rule]: level } },
        audit: `把“${RULES[rule].label}”设为“${LEVEL_LABEL[level]}”`,
      };
    }
  }
}
