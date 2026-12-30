import { appendFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BeeProfile, HiveAction } from '@shared/hive';
import { decisionStatus } from '@shared/quorum';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog, toCsv } from './audit-log';
import { SoulStore } from './soul-store';
import { HiveStore } from './store';

const profile: BeeProfile = {
  name: 'Scout',
  instructions: 'Research\n\nCite every source.',
  icon: 'search',
  runtimeId: 'codex',
  model: '',
};

describe('HiveStore', () => {
  let directory: string;
  let file: string;
  let audit: AuditLog;
  let store: HiveStore;

  const open = async () => {
    const opened = new HiveStore(
      file,
      audit,
      new SoulStore(join(directory, 'bots')),
      (folder) => folder === '/picked',
    );
    await opened.load();
    return opened;
  };
  const run = async (action: HiveAction) => {
    const result = await store.dispatch(action);
    if (!result.ok) throw new Error(result.message);
    const hive = result.hives.find((candidate) => candidate.id === result.hiveId);
    return { hiveId: result.hiveId, hive };
  };
  const create = async () =>
    (await run({ type: 'hive.create', name: 'H', folder: '/picked' })).hiveId;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'alveary-hives-'));
    file = join(directory, 'hives.json');
    audit = new AuditLog(join(directory, 'audit.jsonl'));
    store = await open();
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('persists hives across restarts and audits each change', async () => {
    const hiveId = await create();
    await run({ type: 'bee.add', hiveId, profile });
    expect((await open()).snapshot).toEqual(store.snapshot);
    expect((await audit.list(hiveId)).map((entry) => entry.action)).toEqual([
      '添加 Bot“Scout”',
      '创建项目“H”',
    ]);
  });

  describe('SOUL.md', () => {
    const soulOf = (beeId: string) => join(directory, 'bots', beeId, 'SOUL.md');
    const add = async () => {
      const hiveId = await create();
      const { hive } = await run({ type: 'bee.add', hiveId, profile });
      return { hiveId, beeId: hive?.bees[0]?.id ?? '' };
    };
    const bee = (from: HiveStore) => from.snapshot.hives[0]?.bees[0];

    it('is written for a new bee, updated with it and removed with it', async () => {
      const { hiveId, beeId } = await add();
      expect(await readFile(soulOf(beeId), 'utf8')).toBe(`${profile.instructions}\n`);
      expect(bee(store)?.role).toBe('Research');
      const changed = { ...profile, instructions: '# Review\nBe strict.' };
      await run({ type: 'bee.update', hiveId, beeId, profile: changed });
      expect(await readFile(soulOf(beeId), 'utf8')).toBe('# Review\nBe strict.\n');
      expect(bee(store)?.role).toBe('Review');
      await run({ type: 'bee.remove', hiveId, beeId });
      expect(await readdir(join(directory, 'bots'))).toEqual([]);
    });

    it('removes the files of every bee with the project', async () => {
      const { hiveId } = await add();
      await run({ type: 'hive.remove', hiveId });
      expect(await readdir(join(directory, 'bots'))).toEqual([]);
    });

    it('picks up edits the user made to the file', async () => {
      const { beeId } = await add();
      await writeFile(soulOf(beeId), '\ufeff- Write docs\r\n');
      await store.syncSouls();
      expect(bee(store)).toMatchObject({ role: 'Write docs', instructions: '- Write docs' });
      await writeFile(soulOf(beeId), 'x'.repeat(50_000));
      expect(bee(await open())?.instructions).toHaveLength(20_000);
    });

    it('is created for bees saved by an older version', async () => {
      const { beeId } = await add();
      const saved = JSON.parse(await readFile(file, 'utf8'));
      Object.assign(saved.hives[0].bees[0], { role: 'Coding', instructions: 'Small changes.' });
      await writeFile(file, JSON.stringify(saved));
      await rm(join(directory, 'bots'), { recursive: true });
      const reopened = await open();
      expect(await readFile(soulOf(beeId), 'utf8')).toBe('Coding\n\nSmall changes.\n');
      expect(bee(reopened)?.role).toBe('Coding');
      expect(bee(await open())).toEqual(bee(reopened));
    });

    it('is required and never escapes its folder', async () => {
      const hiveId = await create();
      for (const instructions of ['  ', '# ---']) {
        const action = { type: 'bee.add', hiveId, profile: { ...profile, instructions } };
        expect(await store.dispatch(action)).toMatchObject({ ok: false });
      }
      expect(() => new SoulStore(directory).pathOf('../x')).toThrow();
    });
  });

  it('round-trips the sample hive through validation', async () => {
    await run({ type: 'hive.createSample' });
    const reopened = await open();
    expect(reopened.snapshot).toEqual(store.snapshot);
    expect(reopened.snapshot.corruptBackup).toBeUndefined();
  });

  it('refuses folders the user did not pick', async () => {
    expect(await store.dispatch({ type: 'hive.create', name: 'H', folder: '/etc' })).toMatchObject({
      ok: false,
    });
    expect(store.snapshot.hives).toEqual([]);
  });

  it('refuses malformed actions, unknown agents and duplicate names', async () => {
    const hiveId = await create();
    await run({ type: 'bee.add', hiveId, profile });
    for (const action of [
      null,
      { type: 'hive.explode' },
      { type: 'waggle.post', hiveId, to: 'hive', text: '   ' },
      { type: 'waggle.post', hiveId, to: 'nobody', text: 'hi' },
      { type: 'bee.add', hiveId, profile },
      { type: 'bee.add', hiveId, profile: { ...profile, name: 'B', runtimeId: 'rm -rf' } },
    ]) {
      expect(await store.dispatch(action)).toMatchObject({ ok: false });
    }
  });

  it('keeps the safety floor for guarded rules', async () => {
    const hiveId = await create();
    for (const [rule, level] of [
      ['spending', 'allow'],
      ['outbound', 'allow'],
      ['secrets', 'ask'],
    ]) {
      expect(await store.dispatch({ type: 'rule.set', hiveId, rule, level })).toMatchObject({
        ok: false,
      });
    }
    const { hive } = await run({ type: 'rule.set', hiveId, rule: 'terminal', level: 'deny' });
    expect(hive?.rules.terminal).toBe('deny');
  });

  it('releases the waiting bee when the user rules, and can take it back', async () => {
    const { hiveId, hive } = await run({ type: 'hive.createSample' });
    const decisionId = hive?.decisions[0]?.id ?? '';
    const guard = (current: typeof hive) => current?.bees.find((bee) => bee.id === 'guard-01');
    const ruled = await run({
      type: 'decision.rule',
      hiveId,
      decisionId,
      choice: 'approved',
      note: '',
    });
    expect(guard(ruled.hive)?.status).toBe('idle');
    const reopened = await run({ type: 'decision.reopen', hiveId, decisionId });
    expect(guard(reopened.hive)?.status).toBe('waiting');
    expect(reopened.hive?.decisions[0] && decisionStatus(reopened.hive.decisions[0])).toBe(
      'waiting',
    );
    expect((await open()).snapshot.corruptBackup).toBeUndefined();
  });

  it('stops waiting for a removed bee and disables its private memories', async () => {
    const { hiveId } = await run({ type: 'hive.createSample' });
    await run({ type: 'bee.remove', hiveId, beeId: 'guard-01' });
    const { hive } = await run({ type: 'bee.remove', hiveId, beeId: 'scribe-01' });
    expect(hive?.decisions[0]?.votes.map((vote) => vote.beeId)).toEqual([
      'forager-b',
      'forager-a',
      'scout-01',
      'scribe-01',
    ]);
    const memory = hive?.memories.find((candidate) => candidate.scope === 'scribe-01');
    expect(memory?.enabled).toBe(false);
    expect(
      await store.dispatch({
        type: 'memory.setEnabled',
        hiveId,
        memoryId: memory?.id,
        enabled: true,
      }),
    ).toMatchObject({ ok: false });
  });

  it('sets a corrupt file aside instead of overwriting it', async () => {
    await writeFile(file, '{ "version": 1, "hives": [{}] }');
    const reopened = await open();
    expect(reopened.snapshot.hives).toEqual([]);
    const backup = reopened.snapshot.corruptBackup ?? '';
    expect(await readFile(backup, 'utf8')).toContain('"hives": [{}]');
    expect(await readdir(directory)).not.toContain('hives.json');
  });

  it('skips a truncated audit line', async () => {
    const hiveId = await create();
    await appendFile(join(directory, 'audit.jsonl'), '{"hiveId":"x');
    expect(await audit.list(hiveId)).toHaveLength(1);
  });
});

it('toCsv quotes cells and defuses formulas', () => {
  const csv = toCsv([
    { id: '1', hiveId: 'h', at: 'T', actor: 'user', action: '=HYPERLINK("x")', basis: 'a,b' },
  ]);
  expect(csv).toContain(`"T","你","'=HYPERLINK(""x"")","a,b"`);
});
