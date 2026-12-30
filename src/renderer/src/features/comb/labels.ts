import type { Memory } from '@shared/hive';

export const KINDS: { value: Memory['kind']; label: string }[] = [
  { value: 'fact', label: '事实' },
  { value: 'rule', label: '规则' },
  { value: 'decision', label: '决定' },
  { value: 'file', label: '文件' },
];

export function kindLabel(kind: Memory['kind']): string {
  return KINDS.find((candidate) => candidate.value === kind)?.label ?? kind;
}
