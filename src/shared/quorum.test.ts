import { describe, expect, it } from 'vitest';
import type { Decision } from './hive';
import { decisionStatus, votesNeeded } from './quorum';

type Choice = Decision['votes'][number]['choice'];
const decide = (choices: Choice[], extra: Partial<Decision> = {}): Decision => ({
  id: 'd',
  title: 'Plan B',
  detail: '',
  at: '2026-01-01T00:00:00.000Z',
  needsUser: false,
  votes: choices.map((choice, index) => ({ beeId: `b${index}`, choice, reason: '' })),
  ...extra,
});

describe('decisionStatus', () => {
  it('needs four votes out of five', () => {
    expect(votesNeeded(5)).toBe(4);
    expect(decisionStatus(decide(['agree', 'agree', 'agree', 'pending', 'pending']))).toBe(
      'voting',
    );
    expect(decisionStatus(decide(['agree', 'agree', 'agree', 'agree', 'disagree']))).toBe('passed');
  });

  it('rejects as soon as agreement is out of reach', () => {
    expect(decisionStatus(decide(['disagree', 'disagree', 'pending', 'pending', 'pending']))).toBe(
      'rejected',
    );
  });

  it('never passes a guarded decision without the user', () => {
    const votes: Choice[] = ['agree', 'agree', 'agree', 'agree', 'agree'];
    expect(decisionStatus(decide(votes, { needsUser: true }))).toBe('waiting');
    expect(decisionStatus(decide([]))).toBe('waiting');
  });

  it('lets the user overrule the votes', () => {
    const at = '2026-01-01T00:00:00.000Z';
    expect(
      decisionStatus(decide(['agree'], { ruling: { choice: 'rejected', note: '', at } })),
    ).toBe('rejected');
    expect(
      decisionStatus(decide(['disagree'], { ruling: { choice: 'approved', note: '', at } })),
    ).toBe('passed');
  });
});
