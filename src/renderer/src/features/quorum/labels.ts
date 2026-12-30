import type { Decision } from '@shared/hive';
import { type DecisionStatus, decisionStatus } from '@shared/quorum';

const LABEL: Record<DecisionStatus, string> = {
  voting: '表态中',
  waiting: '等你批准',
  passed: '已通过',
  rejected: '未通过',
};

const TAG: Record<DecisionStatus, string> = {
  voting: 'tag',
  waiting: 'tag tag-ask',
  passed: 'tag tag-ok',
  rejected: 'tag tag-quiet',
};

export const decisionLabel = (decision: Decision) => LABEL[decisionStatus(decision)];
export const decisionTag = (decision: Decision) => TAG[decisionStatus(decision)];
