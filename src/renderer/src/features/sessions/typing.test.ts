import { describe, expect, it } from 'vitest';
import { nextLength } from './typing';

describe('nextLength', () => {
  it('goes one by one when close, faster when behind, and always arrives', () => {
    expect(nextLength('abcdef', 2)).toBe(3);
    expect(nextLength('x'.repeat(1200), 0)).toBe(100);
    let [length, frames] = [0, 0];
    for (; length < 5000; frames += 1) length = nextLength('x'.repeat(5000), length);
    expect(length).toBe(5000);
    expect(frames).toBeLessThan(120);
  });

  it('never cuts an emoji in half', () => {
    expect(nextLength('a🐝', 1)).toBe(3);
  });
});
