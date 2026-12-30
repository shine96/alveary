import type { BeeIcon } from '@shared/hive';

const PATHS: Record<BeeIcon, string> = {
  chart: 'M3 13h10M4.5 11V7M8 11V3.5M11.5 11V8.5',
  compass: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM10.5 5.5L9 9l-3.5 1.5L7 7z',
  shield: 'M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4z',
  cube: 'M8 2l5 3v6l-5 3-5-3V5zM8 8v6M8 8l5-3M8 8L3 5',
  search: 'M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 10l3.5 3.5',
  pen: 'M3 13l1-3.5L10.5 3 13 5.5 6.5 12z',
  chat: 'M3 3.5h10v7H7L4.5 13v-2.5H3z',
};

export const BEE_ICONS: { value: BeeIcon; label: string }[] = [
  { value: 'compass', label: '探查' },
  { value: 'search', label: '搜集' },
  { value: 'chart', label: '分析' },
  { value: 'cube', label: '构建' },
  { value: 'pen', label: '撰写' },
  { value: 'shield', label: '审查' },
  { value: 'chat', label: '沟通' },
];

export function BeeGlyph({ icon }: { icon: BeeIcon }) {
  return (
    <span className="bee-glyph" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="16" height="16" role="presentation">
        <path d={PATHS[icon]} />
      </svg>
    </span>
  );
}
