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
      join(directory, 'workspaces'),
    );
    await opened.load();
    return opened;
  };
  const run = async (action: HiveAction) => {
    const result = await store.dispatch(action);
    if (!result.ok) throw new Error(result.message);
    const hive = result.hives.find((candidate) => candidate.id === result.id);
    return { id: result.id, hiveId: result.id, hive };
  };
  const createBot = async (extra: Partial<BeeProfile> = {}) =>
    (await run({ type: 'bot.create', profile: { ...profile, ...extra } })).id;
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
    await run({ type: 'hive.setBees', hiveId, beeIds: [await createBot()] });
    expect((await open()).snapshot).toEqual(store.snapshot);
    expect((await audit.list(hiveId)).map((entry) => entry.action)).toEqual([
      '项目成员改为：Scout',
      '创建项目“H”',
    ]);
  });

  describe('SOUL.md', () => {
    const soulOf = (beeId: string) => join(directory, 'bots', beeId, 'SOUL.md');
    const add = async () => {
      const hiveId = await create();
      const beeId = await createBot();
      await run({ type: 'hive.setBees', hiveId, beeIds: [beeId] });
      return { hiveId, beeId };
    };
    const bee = (from: HiveStore) => from.snapshot.hives[0]?.bees[0];

    it('is written for a new bee, updated with it and removed with it', async () => {
      const { beeId } = await add();
      expect(await readFile(soulOf(beeId), 'utf8')).toBe(`${profile.instructions}\n`);
      expect(bee(store)?.role).toBe('Research');
      const changed = { ...profile, instructions: '# Review\nBe strict.' };
      await run({ type: 'bot.update', botId: beeId, profile: changed });
      expect(await readFile(soulOf(beeId), 'utf8')).toBe('# Review\nBe strict.\n');
      expect(bee(store)?.role).toBe('Review');
      await run({ type: 'bot.remove', botId: beeId });
      expect(await readdir(join(directory, 'bots'))).toEqual([]);
      expect(store.snapshot).toMatchObject({ bots: [], hives: [{ bees: [] }] });
    });

    it('has its own folder, which is kept only when the bot left files in it', async () => {
      const workspaces = join(directory, 'workspaces');
      const [kept, empty] = [await createBot(), await createBot({ name: 'Empty' })];
      expect(await store.openFolder(kept)).toBe(join(workspaces, kept));
      await store.openFolder(empty);
      await writeFile(join(workspaces, kept, 'report.md'), 'x');
      expect(await readFile(file, 'utf8')).not.toContain('workspaces');
      await run({ type: 'bot.remove', botId: kept });
      await run({ type: 'bot.remove', botId: empty });
      expect(await readdir(workspaces)).toEqual([kept]);
      expect(await store.openFolder(kept)).toBeUndefined();
    });

    it('stays when the project is removed', async () => {
      const { hiveId, beeId } = await add();
      await run({ type: 'hive.remove', hiveId });
      expect(store.snapshot).toMatchObject({ hives: [], bots: [{ id: beeId }] });
      expect(await readFile(soulOf(beeId), 'utf8')).toContain('Research');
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
      delete saved.bots;
      Object.assign(saved.hives[0].bees[0], { role: 'Coding', instructions: 'Small changes.' });
      await writeFile(file, JSON.stringify(saved));
      await rm(join(directory, 'bots'), { recursive: true });
      const reopened = await open();
      expect(await readFile(soulOf(beeId), 'utf8')).toBe('Coding\n\nSmall changes.\n');
      expect(bee(reopened)?.role).toBe('Coding');
      expect(bee(await open())).toEqual(bee(reopened));
    });

    it('is required and never escapes its folder', async () => {
      for (const instructions of ['  ', '# ---']) {
        const action = { type: 'bot.create', profile: { ...profile, instructions } };
        expect(await store.dispatch(action)).toMatchObject({ ok: false });
      }
      expect(() => new SoulStore(directory).pathOf('../x')).toThrow();
    });
  });

  it('drops the sample project added by an older version', async () => {
    const hiveId = await create();
    await create();
    const saved = JSON.parse(await readFile(file, 'utf8'));
    // 更早的版本靠这一项校验，要一直写着。
    expect(saved.hives[0].sample).toBe(false);
    saved.hives[1].sample = true;
    saved.hives[1].honey = { title: 'T', sections: [] };
    delete saved.hives[1].folder;
    await writeFile(file, JSON.stringify(saved));
    const { snapshot } = await open();
    expect(snapshot.hives.map((hive) => hive.id)).toEqual([hiveId]);
    expect(snapshot.corruptBackup).toBeUndefined();
  });

  it('refuses folders the user did not pick', async () => {
    expect(await store.dispatch({ type: 'hive.create', name: 'H', folder: '/etc' })).toMatchObject({
      ok: false,
    });
    expect(store.snapshot.hives).toEqual([]);
  });

  it('refuses malformed actions, unknown agents and duplicate names', async () => {
    const hiveId = await create();
    await createBot();
    for (const action of [
      null,
      { type: 'hive.explode' },
      { type: 'waggle.post', hiveId, to: 'hive', text: '   ' },
      { type: 'waggle.post', hiveId, to: 'nobody', text: 'hi' },
      { type: 'bot.create', profile },
      { type: 'hive.setBees', hiveId, beeIds: ['nobody'] },
      { type: 'bot.create', profile: { ...profile, name: 'B', runtimeId: 'rm -rf' } },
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

  it('keeps the access of each conversation, and forgets it when the bot leaves', async () => {
    const hiveId = await create();
    const botId = await createBot();
    await run({ type: 'hive.setBees', hiveId, beeIds: [botId] });
    const set = (hive: string, threadId: string, access = 'full') =>
      store.dispatch({ type: 'access.set', hiveId: hive, threadId, access });
    for (const [hive, thread] of [
      [hiveId, hiveId],
      [hiveId, botId],
      [botId, botId],
    ] as const) {
      expect(await set(hive, thread)).toMatchObject({ ok: true });
    }
    expect(store.find(hiveId)?.access).toEqual({ [hiveId]: 'full', [botId]: 'full' });
    expect(store.find(botId)?.access).toEqual({ [botId]: 'full' });
    expect(await set(hiveId, 'nobody')).toMatchObject({ ok: false });
    expect(await set(botId, hiveId)).toMatchObject({ ok: false });
    expect(await set(hiveId, botId, 'everything')).toMatchObject({ ok: false });
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.bots[0].access).toBe('full');

    await run({ type: 'hive.setBees', hiveId, beeIds: [] });
    await run({ type: 'hive.setBees', hiveId, beeIds: [botId] });
    expect(store.find(hiveId)?.access).toEqual({ [hiveId]: 'full' });
  });

  it('releases the waiting bee when the user rules, and can take it back', async () => {
    const hiveId = await create();
    await run({ type: 'hive.setBees', hiveId, beeIds: [await createBot()] });
    const proposal = { title: 'T', detail: '', needsUser: true };
    const { hive } = await run({ type: 'decision.propose', hiveId, ...proposal });
    const decisionId = hive?.decisions[0]?.id ?? '';
    const saved = JSON.parse(await readFile(file, 'utf8'));
    Object.assign(saved.hives[0].bees[0], { status: 'waiting', waitingFor: decisionId });
    saved.hives[0].decisions[0].votes[0].choice = 'agree';
    await writeFile(file, JSON.stringify(saved));
    store = await open();
    const guard = (current: typeof hive) => current?.bees[0];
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

  it('keeps a bot in several projects in step, with a status of its own in each', async () => {
    const [one, two] = [await create(), await create()];
    const botId = await createBot();
    for (const hiveId of [one, two]) await run({ type: 'hive.setBees', hiveId, beeIds: [botId] });
    store.setBeeStatus(one, botId, { status: 'running', activity: 'a' });
    await run({ type: 'bot.update', botId, profile: { ...profile, model: 'x:y' } });
    expect(store.snapshot.hives.map((hive) => hive.bees[0])).toMatchObject([
      { model: 'x:y', status: 'running' },
      { model: 'x:y', status: 'idle' },
    ]);
    // 重新设置成员时，已经在的 Bot 保留状态。
    await run({
      type: 'hive.setBees',
      hiveId: one,
      beeIds: [await createBot({ name: 'N' }), botId],
    });
    expect(store.snapshot.hives[0]?.bees).toMatchObject([{ name: 'N' }, { status: 'running' }]);
    expect((await audit.list(two))[0]?.action).toBe('修改 Bot“Scout”');
  });

  it('collects bots from projects saved by an older version', async () => {
    const [one, two] = [await create(), await create()];
    const first = await createBot();
    const second = await createBot({ name: 'Other' });
    await run({ type: 'hive.setBees', hiveId: one, beeIds: [first] });
    await run({ type: 'hive.setBees', hiveId: two, beeIds: [second] });
    const saved = JSON.parse(await readFile(file, 'utf8'));
    delete saved.bots;
    saved.hives[1].bees[0].name = 'Scout';
    await writeFile(file, JSON.stringify(saved));
    const { snapshot } = await open();
    expect(snapshot.bots.map(({ id, name }) => [id, name])).toEqual([
      [first, 'Scout'],
      [second, 'Scout-2'],
    ]);
    expect(snapshot.hives[1]?.bees[0]?.name).toBe('Scout-2');
  });

  it('stops waiting for a bot that left and disables its private memories', async () => {
    const hiveId = await create();
    const botId = await createBot();
    await run({ type: 'hive.setBees', hiveId, beeIds: [botId] });
    const decision = { title: 'T', detail: '', needsUser: false };
    await run({ type: 'decision.propose', hiveId, ...decision });
    const content = { kind: 'fact' as const, title: 'M', body: '', source: '', scope: botId };
    await run({ type: 'memory.add', hiveId, content });
    const { hive } = await run({ type: 'hive.setBees', hiveId, beeIds: [] });
    expect(hive?.decisions[0]?.votes).toEqual([]);
    const [memory] = hive?.memories ?? [];
    expect(memory?.enabled).toBe(false);
    const enable = { type: 'memory.setEnabled', hiveId, memoryId: memory?.id, enabled: true };
    expect(await store.dispatch(enable)).toMatchObject({ ok: false });
    expect(store.snapshot.bots).toHaveLength(1);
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
