import type { Hive, HiveAction } from '@shared/hive';
import { defaultRules, isLevelAllowed, LEVEL_LABEL, RULES } from '@shared/rules';
import { summarizeSoul } from '@shared/soul';
import { TEAM_MODES } from '@shared/team';
import { createSampleHive } from './sample';

/** 可以直接给用户看的失败原因。 */
export class HiveError extends Error {}

export interface ReducerContext {
  now: string;
  newId(): string;
}

export interface Reduction {
  hives: Hive[];
  hiveId: string;
  /** 写进审计记录的一句话。 */
  audit: string;
}

type HiveScoped = Exclude<
  HiveAction,
  { type: 'hive.create' | 'hive.createSample' | 'hive.remove' }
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
export function reduce(hives: Hive[], action: HiveAction, context: ReducerContext): Reduction {
  const { now, newId } = context;
  switch (action.type) {
    case 'hive.create': {
      const hive: Hive = {
        id: newId(),
        name: action.name,
        goal: '',
        folder: action.folder,
        sample: false,
        paused: false,
        mode: 'orchestrate',
        at: now,
        bees: [],
        waggle: [],
        memories: [],
        decisions: [],
        rules: defaultRules(),
      };
      return { hives: [...hives, hive], hiveId: hive.id, audit: `创建项目“${hive.name}”` };
    }
    case 'hive.createSample': {
      const hive = createSampleHive(context);
      return { hives: [...hives, hive], hiveId: hive.id, audit: '添加示例项目' };
    }
    case 'hive.remove': {
      const hive = find(hives, action.hiveId, '个项目');
      return {
        hives: hives.filter((candidate) => candidate !== hive),
        hiveId: hive.id,
        audit: `删除项目“${hive.name}”`,
      };
    }
    default: {
      const hive = find(hives, action.hiveId, '个项目');
      const { change, audit } = reduceHive(hive, action, context);
      return { hives: replace(hives, hive.id, change), hiveId: hive.id, audit };
    }
  }
}

function reduceHive(
  hive: Hive,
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

    case 'bee.add':
    case 'bee.update': {
      const { profile } = action;
      const role = summarizeSoul(profile.instructions);
      if (!role) throw new HiveError('角色定义里没有文字');
      const beeId = action.type === 'bee.update' ? action.beeId : undefined;
      if (hive.bees.some((bee) => bee.name === profile.name && bee.id !== beeId)) {
        throw new HiveError(`已经有一个叫“${profile.name}”的 Bot`);
      }
      if (beeId) {
        find(hive.bees, beeId, '个 Bot');
        return {
          change: { bees: replace(hive.bees, beeId, { ...profile, role }) },
          audit: `修改 Bot“${profile.name}”`,
        };
      }
      const bee = {
        ...profile,
        role,
        id: newId(),
        status: 'idle' as const,
        activity: '还没有接到工作',
      };
      return { change: { bees: [...hive.bees, bee] }, audit: `添加 Bot“${bee.name}”` };
    }
    case 'bee.remove': {
      const bee = find(hive.bees, action.beeId, '个 Bot');
      return {
        change: {
          bees: hive.bees.filter((candidate) => candidate !== bee),
          // 已投的票保留，没投的不再等它。
          decisions: hive.decisions.map((decision) => ({
            ...decision,
            votes: decision.votes.filter(
              (vote) => vote.beeId !== bee.id || vote.choice !== 'pending',
            ),
          })),
          // 只给它用的记忆停用，用户可以改范围后再启用。
          memories: hive.memories.map((memory) =>
            memory.scope === bee.id ? { ...memory, enabled: false } : memory,
          ),
        },
        audit: `移除 Bot“${bee.name}”`,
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
