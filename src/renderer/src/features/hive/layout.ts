/** 平顶六边形蜂巢的排布：第 0 格在中心，之后一圈一圈向外。 */
export interface Cell {
  q: number;
  r: number;
}

export interface Point {
  x: number;
  y: number;
}

export const CELL_WIDTH = 188;
export const CELL_HEIGHT = 162;
const COLUMN_STEP = 150;
const ROW_STEP = 176;

const DIRECTIONS: readonly Cell[] = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
];

export function spiral(count: number): Cell[] {
  const cells: Cell[] = count > 0 ? [{ q: 0, r: 0 }] : [];
  for (let ring = 1; cells.length < count; ring += 1) {
    // 从正上方出发，沿六条边走完一圈。
    const around: Cell[] = [];
    let cell: Cell = { q: 0, r: -ring };
    for (const direction of DIRECTIONS) {
      for (let step = 0; step < ring; step += 1) {
        around.push(cell);
        cell = { q: cell.q + direction.q, r: cell.r + direction.r };
      }
    }
    // 画布偏宽，所以第二圈起从正右方开始放，先占横向空间。
    const start = ring === 1 ? 0 : ring + Math.floor(ring / 2);
    cells.push(...around.slice(start), ...around.slice(0, start));
  }
  return cells.slice(0, count);
}

/** 蜂室中心点，以中心蜂室为原点。 */
export function toPoint({ q, r }: Cell): Point {
  return { x: q * COLUMN_STEP, y: (r + q / 2) * ROW_STEP };
}

/** 把 count 个蜂室排好，返回画布尺寸和每格左上角的位置。 */
export function layoutCells(count: number): { width: number; height: number; origins: Point[] } {
  const points = spiral(count).map(toPoint);
  if (points.length === 0) return { width: 0, height: 0, origins: [] };
  const minX = Math.min(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const origins = points.map((point) => ({ x: point.x - minX, y: point.y - minY }));
  return {
    width: Math.max(...origins.map((origin) => origin.x)) + CELL_WIDTH,
    height: Math.max(...origins.map((origin) => origin.y)) + CELL_HEIGHT,
    origins,
  };
}
