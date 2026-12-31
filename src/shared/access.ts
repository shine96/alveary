import type { Hive } from './hive';
import type { Rules } from './rules';

/** 一段对话的权限，由用户在输入框里选。越往后 Bot 能自己做的越多。 */
export const ACCESS_LEVELS = ['read', 'ask', 'rules', 'full'] as const;
export type Access = (typeof ACCESS_LEVELS)[number];

export const ACCESS: Record<Access, { label: string; about: string }> = {
  read: { label: '只读', about: '只能看文件夹里的文件，不能改动，也不能运行命令' },
  ask: { label: '逐项审批', about: '每次改文件、运行命令都先问你' },
  rules: { label: '默认权限', about: '改文件直接做，运行命令、删除和覆盖先问你' },
  full: { label: '完全访问', about: '改文件、运行命令、删除都直接做，不再问你' },
};

/** 项目的规则可以在 Propolis 里改，所以不能写死默认权限会做什么。 */
export function describeAccess(access: Access, inProject: boolean): string {
  return access === 'rules' && inProject ? '按这个项目在 Propolis 里的规则' : ACCESS[access].about;
}

export function accessOf(hive: Pick<Hive, 'access'>, threadId: string): Access {
  return hive.access?.[threadId] ?? 'rules';
}

/** 完全访问只省去询问。用户明确禁止的仍然禁止，对外发送、花钱和密码是安全底线，不放开。 */
export function openRules(rules: Rules): Rules {
  const open = { ...rules };
  for (const id of ['project-files', 'terminal', 'destructive'] as const) {
    if (open[id] === 'ask') open[id] = 'allow';
  }
  return open;
}
