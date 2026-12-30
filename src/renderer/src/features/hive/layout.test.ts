import { describe, expect, it } from 'vitest';
import { CELL_HEIGHT, CELL_WIDTH, layoutCells, spiral, toPoint } from './layout';

describe('hive layout', () => {
  it('fills the centre, then whole rings, without repeating a cell', () => {
    const cells = spiral(37);
    expect(new Set(cells.map(({ q, r }) => `${q},${r}`)).size).toBe(37);
    const ring = ({ q, r }: { q: number; r: number }) =>
      Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    expect(cells.map(ring)).toEqual([
      0,
      ...Array<number>(6).fill(1),
      ...Array<number>(12).fill(2),
      ...Array<number>(18).fill(3),
    ]);
  });

  it('places the first ring around the centre at even distances', () => {
    const distances = spiral(7)
      .slice(1)
      .map(toPoint)
      .map(({ x, y }) => Math.hypot(x, y));
    expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(3);
  });

  it('puts the eighth cell to the right, not on top', () => {
    const eighth = toPoint(spiral(8)[7] ?? { q: 0, r: 0 });
    expect(eighth.x).toBeGreaterThan(CELL_WIDTH);
    expect(Math.abs(eighth.y)).toBeLessThan(CELL_HEIGHT);
  });

  it('keeps every cell inside the canvas', () => {
    expect(layoutCells(0)).toEqual({ width: 0, height: 0, origins: [] });
    const { width, height, origins } = layoutCells(8);
    for (const { x, y } of origins) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + CELL_WIDTH).toBeLessThanOrEqual(width);
      expect(y + CELL_HEIGHT).toBeLessThanOrEqual(height);
    }
  });
});
