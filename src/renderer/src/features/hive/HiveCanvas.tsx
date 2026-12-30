import type { Bee, BeeStatus, WaggleMessage } from '@shared/hive';
import { CELL_HEIGHT, CELL_WIDTH, layoutCells } from './layout';

export const STATUS_LABEL: Record<BeeStatus, string> = {
  running: '执行中',
  waiting: '等你确认',
  idle: '空闲',
  failed: '出错',
};

interface HiveCanvasProps {
  bees: Bee[];
  waggle: WaggleMessage[];
  selectedId: string | undefined;
  onSelect(id: string): void;
}

export function HiveCanvas({ bees, waggle, selectedId, onSelect }: HiveCanvasProps) {
  const { width, height, origins } = layoutCells(bees.length);
  const centers = new Map(
    bees.map((bee, index) => {
      const origin = origins[index] ?? { x: 0, y: 0 };
      return [bee.id, { x: origin.x + CELL_WIDTH / 2, y: origin.y + CELL_HEIGHT / 2 }] as const;
    }),
  );
  // 只有两端都是蜂时才画线，发往 quorum 或 comb 的消息没有对应蜂室。
  const links = waggle.flatMap((message) => {
    const from = centers.get(message.from);
    const to = centers.get(message.to);
    return from && to ? [{ id: message.id, from, to }] : [];
  });

  return (
    <div className="hive-scroll">
      <div className="hive-canvas" style={{ width, height }}>
        <svg className="hive-links" width={width} height={height} aria-hidden="true">
          <defs>
            <linearGradient id="cell-running" x1="0" y1="0" x2=".7" y2="1">
              <stop offset="0" stopColor="var(--cell-from)" />
              <stop offset="1" stopColor="var(--cell-to)" />
            </linearGradient>
          </defs>
          {links.map(({ id, from, to }) => (
            <line key={id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
          ))}
        </svg>
        {bees.map((bee, index) => (
          <button
            key={bee.id}
            type="button"
            className={`cell cell-${bee.status}`}
            style={{ left: origins[index]?.x, top: origins[index]?.y }}
            aria-pressed={bee.id === selectedId}
            onClick={() => onSelect(bee.id)}
          >
            <svg viewBox="0 0 188 162" aria-hidden="true">
              <polygon className="cell-ring" points="48,3 140,3 185,81 140,159 48,159 3,81" />
              <polygon className="cell-body" points="53,12 135,12 175,81 135,150 53,150 13,81" />
            </svg>
            <span className="cell-text">
              <strong>{bee.name}</strong>
              <span>{bee.role}</span>
              <span className="cell-status">{STATUS_LABEL[bee.status]}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
