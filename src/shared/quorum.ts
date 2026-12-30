import type { Decision, WaggleMessage } from './hive';

export type DecisionStatus = 'voting' | 'waiting' | 'passed' | 'rejected';

/** 五票里要四票：至少 80% 的 Bot 同意。 */
export function votesNeeded(total: number): number {
  return Math.ceil((total * 4) / 5);
}

export function agreedVotes(decision: Decision): number {
  return decision.votes.filter((vote) => vote.choice === 'agree').length;
}

/** 用户的裁决永远优先。没有裁决时按票数算，必须由用户批准的停在 waiting。 */
export function decisionStatus(decision: Decision): DecisionStatus {
  if (decision.ruling) return decision.ruling.choice === 'approved' ? 'passed' : 'rejected';
  const total = decision.votes.length;
  // 没有 Bot 能投票时，只能由用户决定。
  if (total === 0) return 'waiting';
  const disagreed = decision.votes.filter((vote) => vote.choice === 'disagree').length;
  if (disagreed > total - votesNeeded(total)) return 'rejected';
  if (agreedVotes(decision) < votesNeeded(total)) return 'voting';
  return decision.needsUser ? 'waiting' : 'passed';
}

/** 这条消息是不是还等着用户处理。 */
export function isAsking(message: WaggleMessage, decisions: Decision[]): boolean {
  if (message.kind !== 'ask') return false;
  return !decisions.find((candidate) => candidate.id === message.decisionId)?.ruling;
}
