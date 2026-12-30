export const RULE_LEVELS = ['allow', 'ask', 'deny'] as const;
export type RuleLevel = (typeof RULE_LEVELS)[number];

export const RULE_IDS = [
  'project-files',
  'terminal',
  'destructive',
  'outbound',
  'spending',
  'secrets',
] as const;
export type RuleId = (typeof RULE_IDS)[number];
export type Rules = Record<RuleId, RuleLevel>;

interface RuleDefinition {
  label: string;
  initial: RuleLevel;
  /** 能选的档位。安全底线靠这里保证，主进程会再查一次。 */
  levels: readonly RuleLevel[];
}

export const RULES: Record<RuleId, RuleDefinition> = {
  'project-files': { label: '读写项目文件夹', initial: 'allow', levels: RULE_LEVELS },
  terminal: { label: '运行终端命令', initial: 'ask', levels: RULE_LEVELS },
  destructive: { label: '删除或覆盖文件', initial: 'ask', levels: RULE_LEVELS },
  outbound: { label: '对外发送消息或发布内容', initial: 'ask', levels: ['ask', 'deny'] },
  spending: { label: '花钱或改对外价格', initial: 'ask', levels: ['ask', 'deny'] },
  secrets: { label: '读取密码和钥匙串', initial: 'deny', levels: ['deny'] },
};

export const LEVEL_LABEL: Record<RuleLevel, string> = {
  allow: '直接做',
  ask: '先问我',
  deny: '禁止',
};

export function defaultRules(): Rules {
  return Object.fromEntries(RULE_IDS.map((id) => [id, RULES[id].initial])) as Rules;
}

export function isLevelAllowed(rule: RuleId, level: RuleLevel): boolean {
  return RULES[rule].levels.includes(level);
}
