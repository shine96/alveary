import type { Bot, Hive } from '@shared/hive';
import { defaultRules } from '@shared/rules';
import { describe, expect, it } from 'vitest';
import { search } from './match';

const at = '2026-01-01T08:00:00.000Z';
const bots: Bot[] = [
  {
    id: 'guard-01',
    name: 'Guard-01',
    role: '合规审查',
    instructions: '合规审查',
    icon: 'shield',
    runtimeId: 'claude-code',
    model: '',
  },
];
const hive: Hive = {
  id: 'h',
  name: 'H',
  goal: '',
  paused: false,
  mode: 'hive',
  at,
  bees: [],
  waggle: [],
  memories: [
    {
      id: 'm',
      kind: 'decision',
      title: '不采用方案 A',
      body: '',
      source: '',
      scope: 'hive',
      author: 'user',
      at,
      enabled: true,
    },
  ],
  decisions: [{ id: 'd', title: '不采用方案 A', detail: '', at, needsUser: false, votes: [] }],
  rules: defaultRules(),
};

describe('search', () => {
  it('lists only pages before the user types', () => {
    expect(new Set(search(hive, bots, '  ').map((result) => result.group))).toEqual(
      new Set(['页面']),
    );
  });

  it('finds items across groups and ignores case', () => {
    expect(search(hive, bots, 'GUARD')).toContainEqual(
      expect.objectContaining({ group: 'Bot', view: 'bot', itemId: 'guard-01' }),
    );
    expect(search(hive, bots, '方案 A').map((result) => result.group)).toEqual(
      expect.arrayContaining(['记忆', '决策']),
    );
  });

  it('needs every word to match', () => {
    expect(search(hive, bots, '方案 不存在的词')).toEqual([]);
  });

  it('works without a hive', () => {
    expect(search(undefined, [], 'models')).toHaveLength(1);
  });
});
