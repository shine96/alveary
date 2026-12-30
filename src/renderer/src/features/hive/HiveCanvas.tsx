import type { Hive } from '@shared/hive';
import { BeeGlyph } from '../../components/BeeGlyph';
import { CELL_HEIGHT, CELL_WIDTH, layoutCells } from './layout';
import { statusLabel } from './status';

interface HiveCanvasProps {
  hive: Hive;
  selectedId: string | undefined;
  onSelect(id: string): void;
  onAdd(): void;
}

export function HiveCanvas({ hive, selectedId, onSelect, onAdd }: HiveCanvasProps) {
  const { bees, waggle } = hive;
  // 最后一格留给“新建 Bot”。
  const { width, height, origins } = layoutCells(bees.length + 1);
  const addOrigin = origins[bees.length];
  const centers = new Map(
    bees.map((bee, index) => {
      const origin = origins[index] ?? { x: 0, y: 0 };
      return [bee.id, { x: origin.x + CELL_WIDTH / 2, y: origin.y + CELL_HEIGHT / 2 }] as const;
    }),
  );
  // 只有两端都是蜂时才画线，发往 quorum 或 comb 的消息没有对应蜂室。
  const pairs = new Set(waggle.map((message) => [message.from, message.to].sort().join(' ')));
  const links = [...pairs].flatMap((pair) => {
    const [from, to] = pair.split(' ').map((id) => centers.get(id));
    return from && to ? [{ id: pair, from, to }] : [];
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
              <BeeGlyph icon={bee.icon} />
              <strong>{bee.name}</strong>
              <span>{bee.role}</span>
              <span className="cell-status">{statusLabel(hive, bee)}</span>
            </span>
          </button>
        ))}
        {!hive.sample && (
          <button
            type="button"
            className="cell cell-add"
            style={{ left: addOrigin?.x, top: addOrigin?.y }}
            onClick={onAdd}
          >
            <svg viewBox="0 0 188 162" aria-hidden="true">
              <polygon className="cell-body" points="53,12 135,12 175,81 135,150 53,150 13,81" />
            </svg>
            <span className="cell-text">
              <strong>选择 Bot</strong>
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
