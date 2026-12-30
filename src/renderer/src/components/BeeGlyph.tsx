import type { BeeIcon } from '@shared/hive';

const PATHS: Record<BeeIcon, string> = {
  chart: 'M3 13h10M4.5 11V7M8 11V3.5M11.5 11V8.5',
  compass: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM10.5 5.5L9 9l-3.5 1.5L7 7z',
  shield: 'M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4z',
  cube: 'M8 2l5 3v6l-5 3-5-3V5zM8 8v6M8 8l5-3M8 8L3 5',
  search: 'M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 10l3.5 3.5',
  pen: 'M3 13l1-3.5L10.5 3 13 5.5 6.5 12z',
  chat: 'M3 3.5h10v7H7L4.5 13v-2.5H3z',
  code: 'M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5',
  bulb: 'M6.5 14h3M8 2a4 4 0 0 0-2 7.5V11.5h4V9.5A4 4 0 0 0 8 2z',
  book: 'M8 4.5C6.5 3.5 4.5 3.3 3 3.8v8.4c1.5-.5 3.5-.3 5 .7 1.5-1 3.5-1.2 5-.7V3.800c-1.5-.5-3.5-.3-5 .7zM8 4.500v8.4',
  star: 'M8 2l1.8 3.8 4.2.6-3 2.9.7 4.200L8 11.500l-3.7 2 .7-4.2-3-2.9 4.2-.6z',
  flag: 'M4 14V2.500M4 3h8.500l-2 2.8 2 2.800H4',
};

export const BEE_ICONS: { value: BeeIcon; label: string }[] = [
  { value: 'compass', label: '探查' },
  { value: 'search', label: '搜集' },
  { value: 'chart', label: '分析' },
  { value: 'cube', label: '构建' },
  { value: 'pen', label: '撰写' },
  { value: 'shield', label: '审查' },
  { value: 'chat', label: '沟通' },
  { value: 'code', label: '代码' },
  { value: 'bulb', label: '创意' },
  { value: 'book', label: '资料' },
  { value: 'star', label: '星星' },
  { value: 'flag', label: '旗帜' },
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
