import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session } from '@shared/session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentDriver, ToolRequest, TurnOptions } from '../agents/driver';
import { AuditLog } from '../hives/audit-log';
import { SoulStore } from '../hives/soul-store';
import { HiveStore } from '../hives/store';
import { SessionManager } from './manager';

/** 用 `供应商:模型` 时返回一条转发路线。 */
const closed: string[] = [];
const gateway = {
  open: async (ref: string) => {
    const model = ref.split(':')[1];
    if (!model) return null;
    const route = { url: 'http://127.0.0.1:1', token: ref, official: false };
    return { model, gateway: route, close: () => void closed.push(ref) };
  },
};

const run = (command: string): ToolRequest => ({
  callId: command,
  kind: 'command',
  summary: command,
  command,
});

/** 依次尝试每个请求，记下哪些真的执行了。 */
function fakeDriver(requests: ToolRequest[], executed: string[]): AgentDriver {
  return {
    transport: 'claude-agent-sdk',
    async *runTurn({ check, ask, signal }) {
      for (const request of requests) {
        yield { type: 'tool-start', callId: request.callId, summary: request.summary };
        const verdict = await check(request);
        const ok = verdict === 'allow' || (verdict === 'ask' && (await ask(request)));
        signal.throwIfAborted();
        if (ok) executed.push(request.summary);
        yield { type: 'tool-end', callId: request.callId, ok };
      }
    },
  };
}

describe('SessionManager', () => {
  let folder: string;
  let store: HiveStore;
  let audit: AuditLog;
  let hiveId: string;
  let beeId: string;
  let executed: string[];

  const start = (requests: ToolRequest[]) =>
    new SessionManager(
      store,
      audit,
      { 'claude-agent-sdk': fakeDriver(requests, executed) },
      gateway,
      { session: () => {}, hives: () => {} },
    );
  const say = (manager: SessionManager, extra: object = {}) =>
    manager.send({ hiveId, threadId: beeId, text: 'go', images: [], ...extra });
  const session = (manager: SessionManager) => manager.list(hiveId)[0] as Session;
  const pending = (manager: SessionManager) =>
    vi.waitFor(() => {
      const item = session(manager).items.find(
        (candidate) => candidate.kind === 'approval' && candidate.state === 'pending',
      );
      if (!item) throw new Error('No pending approval');
      return item.id;
    });
  const finished = (manager: SessionManager) =>
    vi.waitFor(() => expect(session(manager).running).toBe(false));
  const beeStatus = () => store.snapshot.hives[0]?.bees[0]?.status;

  const addBee = async (profile: object) => {
    const created = await store.dispatch({ type: 'bot.create', profile });
    if (!created.ok) throw new Error(created.message);
    const members = store.snapshot.hives.find((hive) => hive.id === hiveId)?.bees ?? [];
    const beeIds = [...members.map((bee) => bee.id), created.id];
    await store.dispatch({ type: 'hive.setBees', hiveId, beeIds });
  };

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'alveary-sessions-'));
    audit = new AuditLog(join(folder, 'audit.jsonl'));
    store = new HiveStore(
      join(folder, 'hives.json'),
      audit,
      new SoulStore(join(folder, 'bots')),
      () => true,
    );
    executed = [];
    const created = await store.dispatch({ type: 'hive.create', name: 'H', folder });
    hiveId = created.ok ? created.id : '';
    await addBee({
      name: 'B',
      instructions: 'R',
      icon: 'cube',
      runtimeId: 'claude-code',
      model: '',
    });
    beeId = store.snapshot.hives[0]?.bees[0]?.id ?? '';
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('waits for the user, then runs only what was allowed, and audits both', async () => {
    const manager = start([run('make'), run('make install')]);
    expect(await say(manager)).toBeNull();
    const first = await pending(manager);
    expect(beeStatus()).toBe('waiting');
    expect(executed).toEqual([]);
    manager.answer(first, true);
    await vi.waitFor(async () => expect(await pending(manager)).not.toBe(first));
    manager.answer(await pending(manager), false);
    await finished(manager);
    expect(executed).toEqual(['make']);
    expect(beeStatus()).toBe('idle');
    const bases = (await audit.list(hiveId)).filter((entry) => entry.actor === 'B');
    expect(bases.map((entry) => entry.basis)).toEqual(['你已拒绝', '你允许了一次']);
  });

  it('blocks forbidden actions without asking', async () => {
    const manager = start([run('cat ~/.ssh/id_rsa')]);
    await say(manager);
    await finished(manager);
    expect(executed).toEqual([]);
    expect(session(manager).items.map((item) => item.kind)).toEqual(['user', 'tool']);
    expect(session(manager).items[1]).toMatchObject({ state: 'denied' });
  });

  it('pausing the hive stops a session that is waiting for approval', async () => {
    const manager = start([run('make')]);
    await say(manager);
    const id = await pending(manager);
    await store.dispatch({ type: 'hive.setPaused', hiveId, paused: true });
    manager.reconcile();
    await finished(manager);
    manager.answer(id, true);
    expect(executed).toEqual([]);
    expect(await say(manager)).toContain('已暂停');
  });

  it('keeps the talks of one bot in two projects apart', async () => {
    const created = await store.dispatch({ type: 'hive.create', name: 'H2', folder });
    const other = created.ok ? created.id : '';
    await store.dispatch({ type: 'hive.setBees', hiveId: other, beeIds: [beeId] });
    const manager = start([run('make')]);
    await say(manager);
    const approval = await pending(manager);
    expect(await say(manager, { hiveId: other })).toContain('还在执行上一件事');
    expect(manager.list(other)).toEqual([]);
    manager.answer(approval, true);
    await finished(manager);
    expect(await say(manager, { hiveId: other })).toBeNull();
    await vi.waitFor(() => expect(manager.list(other)).toMatchObject([{ running: true }]));
    await store.dispatch({ type: 'hive.setBees', hiveId: other, beeIds: [] });
    manager.reconcile();
    expect(manager.list(other)).toEqual([]);
    expect(manager.list(hiveId)).toHaveLength(1);
  });

  it('refuses agents that are not wired up yet', async () => {
    const [bee] = store.snapshot.hives[0]?.bees ?? [];
    if (!bee) throw new Error('No bee');
    const { name, instructions, icon, model } = bee;
    const profile = { name, instructions, icon, model, runtimeId: 'codex' };
    await store.dispatch({ type: 'bot.update', botId: beeId, profile });
    expect(await say(start([]))).toContain('Codex 还没有接入');
  });

  describe('teams', () => {
    /** 按 Bot 的名字执行脚本。名字从说明里读出来。 */
    const scripted = (
      script: (name: string, options: TurnOptions, turn: number) => Promise<string> | string,
    ) => {
      const turns = new Map<string, number>();
      const calls: { name: string; options: TurnOptions }[] = [];
      const driver: AgentDriver = {
        transport: 'claude-agent-sdk',
        async *runTurn(options) {
          const name = /你是“(.+?)”/.exec(options.instructions)?.[1] ?? '';
          const turn = (turns.get(name) ?? 0) + 1;
          turns.set(name, turn);
          calls.push({ name, options });
          yield { type: 'session', id: `${name}-session` };
          const text = await script(name, options, turn);
          options.signal.throwIfAborted();
          yield { type: 'text', text };
        },
      };
      const manager = new SessionManager(store, audit, { 'claude-agent-sdk': driver }, gateway, {
        session: () => {},
        hives: () => {},
      });
      return { manager, calls };
    };
    const use = (options: TurnOptions, name: string, input: Record<string, string>) =>
      options.tools.find((tool) => tool.name === name)?.run(input) ??
      Promise.reject(new Error(name));
    const texts = (manager: SessionManager) =>
      session(manager).items.map((item) => ('text' in item ? item.text : item.kind));

    beforeEach(async () => {
      const profile = {
        name: 'C',
        instructions: 'R',
        icon: 'cube',
        runtimeId: 'claude-code',
        model: 'own:model',
      };
      await addBee(profile);
    });

    it('orchestrates: the lead assigns work and gets the result back', async () => {
      let answer = '';
      const { manager, calls } = scripted(async (name, options) => {
        if (name === 'C') return 'built it';
        expect(await use(options, 'assign', { bot: 'nobody', task: 'x' })).toContain('可以选：C');
        answer = await use(options, 'assign', { bot: 'C', task: 'build' });
        return 'all done';
      });
      const image = { mediaType: 'image/png', data: 'AAAA', thumbnail: 'data:image/png;base64,AA' };
      expect(await say(manager, { threadId: hiveId, effort: 'high', images: [image] })).toBeNull();
      await finished(manager);
      expect(answer).toBe('built it');
      expect(texts(manager)).toEqual(['go', 'build', 'built it', 'all done']);
      const [lead, worker] = calls;
      expect(lead?.options).toMatchObject({ effort: 'high', images: [image] });
      expect(worker?.options).toMatchObject({ effort: 'high', images: [], tools: [] });
      expect(worker?.options).toMatchObject({ model: 'model', gateway: { token: 'own:model' } });
      expect(closed).toContain('own:model');
      await vi.waitFor(() =>
        expect(store.snapshot.hives[0]?.waggle).toMatchObject([{ kind: 'handoff', text: 'build' }]),
      );
    });

    it('reports a failed worker to the lead instead of stopping everything', async () => {
      let answer = '';
      const { manager } = scripted(async (name, options) => {
        if (name === 'C') throw new Error('boom');
        answer = await use(options, 'assign', { bot: 'C', task: 'build' });
        return 'handled';
      });
      await say(manager, { threadId: hiveId });
      await finished(manager);
      expect(answer).toBe('没有完成：boom');
      expect(texts(manager).at(-1)).toBe('handled');
    });

    it('swarms: everyone starts, sees claims, and is woken by messages', async () => {
      await store.dispatch({ type: 'hive.setMode', hiveId, mode: 'hive' });
      const { manager, calls } = scripted(async (name, options, turn) => {
        if (name === 'C') {
          if (turn === 1) return 'nothing for me';
          return options.prompt;
        }
        expect(await use(options, 'claim', { task: 'docs' })).toContain('还没有人认领');
        await new Promise((resolve) => setTimeout(resolve, 20));
        await use(options, 'tell', { to: 'C', message: 'please review' });
        return 'written';
      });
      await say(manager, { threadId: hiveId });
      await finished(manager);
      expect(calls.map((call) => call.name)).toEqual(['B', 'C', 'C']);
      expect(calls[2]?.options.resume).toBe('C-session');
      expect(texts(manager).some((text) => text.includes('B：please review'))).toBe(true);
    });

    it('stops bees that keep waking each other', async () => {
      await store.dispatch({ type: 'hive.setMode', hiveId, mode: 'hive' });
      const { manager, calls } = scripted(async (_name, options) => {
        await use(options, 'tell', { to: '所有人', message: 'ping' });
        return 'pong';
      });
      await say(manager, { threadId: hiveId });
      await finished(manager);
      expect(calls.length).toBeLessThanOrEqual(8);
    });

    it('does not run one bee in two places', async () => {
      const { manager } = scripted(() => new Promise(() => {}));
      expect(await say(manager)).toBeNull();
      expect(await say(manager, { threadId: hiveId })).toContain('B 还在执行');
    });

    it('rejects malformed input', async () => {
      const { manager } = scripted(() => '');
      const image = { mediaType: 'image/svg+xml', data: 'AAAA', thumbnail: 'data:image/png,' };
      expect(await say(manager, { images: [image] })).toContain('图片不符合要求');
      expect(await say(manager, { text: '  ' })).toContain('先写点内容');
      expect(await say(manager, { skillId: 'user:does-not-exist-xyz' })).toContain(
        '找不到这个 skill',
      );
    });
  });
});
