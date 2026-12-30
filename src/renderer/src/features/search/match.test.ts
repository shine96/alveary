import { describe, expect, it } from 'vitest';
import { createSampleHive } from '../../../../main/hives/sample';
import { search } from './match';

const hive = createSampleHive({
  now: '2026-01-01T08:00:00.000Z',
  newId: () => crypto.randomUUID(),
});

describe('search', () => {
  it('lists only pages before the user types', () => {
    expect(new Set(search(hive, hive.bees, '  ').map((result) => result.group))).toEqual(
      new Set(['页面']),
    );
  });

  it('finds items across groups and ignores case', () => {
    expect(search(hive, hive.bees, 'GUARD')).toContainEqual(
      expect.objectContaining({ group: 'Bot', view: 'bot', itemId: 'guard-01' }),
    );
    expect(search(hive, hive.bees, '方案 A').map((result) => result.group)).toEqual(
      expect.arrayContaining(['记忆', '决策']),
    );
  });

  it('needs every word to match', () => {
    expect(search(hive, hive.bees, '方案 不存在的词')).toEqual([]);
  });

  it('works without a hive', () => {
    expect(search(undefined, [], 'models')).toHaveLength(1);
  });
});
