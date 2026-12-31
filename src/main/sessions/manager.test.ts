import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session } from '@shared/session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AgentDriver,
  SessionLost,
  type ToolRequest,
  type TurnOptions,
} from '../agents/driver';
import { AuditLog } from '../hives/audit-log';
import { SoulStore } from '../hives/soul-store';
import { HiveStore } from '../hives/store';
import { ConversationStore } from './conversations';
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
  let conversations: ConversationStore;
  let executed: string[];

  const start = (requests: ToolRequest[]) =>
    new SessionManager(
      store,
      audit,
      { 'claude-agent-sdk': fakeDriver(requests, executed) },
      gateway,
      conversations,
      { session: () => {}, hives: () => {} },
    );
  const say = (manager: SessionManager, extra: object = {}) =>
    manager.send({ hiveId, threadId: beeId, text: 'go', images: [], files: [], ...extra });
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
      join(folder, 'workspaces'),
    );
    executed = [];
    conversations = new ConversationStore(join(folder, 'conversations'));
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

  it('follows the access of the conversation, also when it changes midway', async () => {
    const setAccess = (access: string, threadId = beeId) =>
      store.dispatch({ type: 'access.set', hiveId, threadId, access });
    // 团队对话的权限不影响单独对话。
    await setAccess('full', hiveId);
    const manager = start([run('make'), run('make test'), run('make all')]);
    await say(manager);
    const first = await pending(manager);
    await setAccess('full');
    manager.answer(first, true);
    await finished(manager);
    expect(executed).toEqual(['make', 'make test', 'make all']);
    const [last] = (await audit.list(hiveId)).filter((entry) => entry.actor === 'B');
    expect(last?.basis).toBe('完全访问，没有询问');

    await setAccess('read');
    await say(manager);
    await finished(manager);
    expect(executed).toHaveLength(3);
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
    await vi.waitFor(() => expect(manager.list(other)).toMatchObject([{ running: false }]));
    await store.dispatch({ type: 'hive.remove', hiveId: other });
    manager.reconcile();
    expect(manager.list(other)).toEqual([]);
    expect(manager.list(hiveId)).toHaveLength(1);
  });

  it('only lets acp agents use models they can reach', async () => {
    const driver: AgentDriver = { transport: 'acp', async *runTurn() {} };
    const quiet = { session: () => {}, hives: () => {} };
    const manager = new SessionManager(
      store,
      audit,
      { acp: driver },
      gateway,
      conversations,
      quiet,
    );
    const use = async (runtimeId: string, model: string) => {
      const profile = { name: 'B', instructions: 'x', icon: 'cube' as const, runtimeId, model };
      await store.dispatch({ type: 'bot.update', botId: beeId, profile });
      return say(manager);
    };
    expect(await use('kimi', 'opus')).toContain('不能用 Claude Code 账号的模型');
    expect(await use('qoder', 'deepseek:chat')).toContain('只能用自己账号的默认模型');
  });

  it('records what an agent did without asking, and does not carry sessions across agents', async () => {
    const turns: TurnOptions[] = [];
    const verdicts: boolean[] = [];
    const driver: AgentDriver = {
      transport: 'acp',
      async *runTurn(options) {
        turns.push(options);
        yield { type: 'session', id: options.runtimeId };
        verdicts.push(await options.report(run('make')));
      },
    };
    const quiet = { session: () => {}, hives: () => {} };
    const manager = new SessionManager(
      store,
      audit,
      { acp: driver },
      gateway,
      conversations,
      quiet,
    );
    for (const runtimeId of ['kimi', 'qwen', 'kimi']) {
      const profile = { name: 'B', instructions: 'x', icon: 'cube' as const, runtimeId, model: '' };
      await store.dispatch({ type: 'bot.update', botId: beeId, profile });
      expect(await say(manager)).toBeNull();
      await finished(manager);
    }
    expect(turns.map((turn) => turn.resume)).toEqual([undefined, undefined, 'kimi']);
    expect(verdicts).toEqual([false, false, false]);
    expect((await audit.list(hiveId))[0]?.basis).toContain('没有先问');
  });

  it('finishes the latest tool when a call id is used again in a later turn', async () => {
    const request: ToolRequest = { callId: 'c1', kind: 'internal', summary: 'x' };
    const manager = start([request]);
    for (let turn = 0; turn < 2; turn += 1) {
      expect(await say(manager)).toBeNull();
      await finished(manager);
    }
    const tools = session(manager).items.filter((item) => item.kind === 'tool');
    expect(tools.map((item) => item.state)).toEqual(['done', 'done']);
  });

  it('talks to a bot without any project, in its own folder and under the default rules', async () => {
    await store.dispatch({ type: 'hive.remove', hiveId });
    const turns: TurnOptions[] = [];
    const driver: AgentDriver = {
      transport: 'claude-agent-sdk',
      async *runTurn(options) {
        turns.push(options);
        const request = run('make');
        yield { type: 'text', text: `${await options.check(request)}` };
        await options.ask(request);
      },
    };
    const quiet = { session: () => {}, hives: () => {} };
    const manager = new SessionManager(
      store,
      audit,
      { 'claude-agent-sdk': driver },
      gateway,
      conversations,
      quiet,
    );
    const solo = () => manager.list(beeId)[0];
    const input = { hiveId: beeId, threadId: beeId, text: 'hi', images: [], files: [] };
    expect(await manager.send(input)).toBeNull();
    const status = () => store.snapshot.solos[0]?.bees[0]?.status;
    await vi.waitFor(() => expect(status()).toBe('waiting'));
    expect(await manager.send(input)).toContain('还在执行');
    const approval = solo()?.items.find((item) => item.kind === 'approval');
    manager.answer(approval?.id ?? '', true);
    await vi.waitFor(() => expect(solo()?.running).toBe(false));
    expect(status()).toBe('idle');
    expect(solo()?.items).toMatchObject([{ text: 'hi' }, { text: 'ask' }, { state: 'allowed' }]);
    expect(turns[0]?.cwd).toBe(join(folder, 'workspaces', beeId));
    expect(existsSync(turns[0]?.cwd ?? '')).toBe(true);
    expect(turns[0]?.instructions).toContain('直接和你对话');
    await store.dispatch({ type: 'bot.remove', botId: beeId });
    manager.reconcile();
    expect(manager.list(beeId)).toEqual([]);
    expect(existsSync(turns[0]?.cwd ?? '')).toBe(false);
  });

  describe('saved conversations', () => {
    /** 每轮回一句话。`lost` 里的会话 id 接不上。 */
    const talking = (turns: TurnOptions[], lost: string[] = []): AgentDriver => ({
      transport: 'claude-agent-sdk',
      async *runTurn(options) {
        turns.push(options);
        if (options.resume && lost.includes(options.resume)) throw new SessionLost('gone');
        yield { type: 'session', id: 's1' };
        yield { type: 'text', text: 'hello' };
      },
    });
    const quiet = { session: () => {}, hives: () => {} };
    /** 相当于重新打开应用。 */
    const reopen = (driver: AgentDriver) => {
      conversations.flush();
      conversations = new ConversationStore(join(folder, 'conversations'));
      const drivers = { 'claude-agent-sdk': driver };
      const manager = new SessionManager(store, audit, drivers, gateway, conversations, quiet);
      manager.restore();
      return manager;
    };

    it('continues after a restart', async () => {
      const turns: TurnOptions[] = [];
      const first = reopen(talking(turns));
      await say(first);
      await finished(first);
      const second = reopen(talking(turns));
      expect(session(second).items).toMatchObject([{ text: 'go' }, { text: 'hello' }]);
      await say(second);
      await finished(second);
      expect(turns.map(({ resume, prompt }) => [resume, prompt])).toEqual([
        [undefined, 'go'],
        ['s1', 'go'],
      ]);
    });

    it('starts over with a recap when the agent lost the session', async () => {
      const turns: TurnOptions[] = [];
      const manager = reopen(talking(turns, ['s1']));
      await say(manager, { text: 'my name is Ann' });
      await finished(manager);
      await say(manager, { text: 'who am I' });
      await finished(manager);
      expect(turns).toHaveLength(3);
      expect(turns[2]?.resume).toBeUndefined();
      expect(turns[2]?.prompt).toMatch(/my name is Ann[\s\S]*你：hello[\s\S]*who am I$/);
      expect(session(manager).items.some((item) => item.kind === 'error')).toBe(false);
    });

    it('shows unfinished work as stopped after a restart', async () => {
      const manager = start([run('make')]);
      await say(manager);
      await pending(manager);
      const reopened = reopen(talking([]));
      expect(session(reopened).running).toBe(false);
      expect(session(reopened).items).toMatchObject([
        { kind: 'user' },
        { kind: 'tool', state: 'failed' },
        { kind: 'approval', state: 'denied' },
      ]);
      manager.stopAll();
      await finished(manager);
    });

    it('is gone after clearing it or removing the bot, but not while running', async () => {
      const files = async () => (await readdir(join(folder, 'conversations'))).length;
      const manager = reopen(talking([]));
      await say(manager);
      expect(manager.clear(hiveId, beeId)).toContain('还在执行');
      await finished(manager);
      conversations.flush();
      expect(await files()).toBe(1);
      expect(manager.clear(hiveId, beeId)).toBeNull();
      expect(await files()).toBe(0);
      await say(manager);
      await store.dispatch({ type: 'bot.remove', botId: beeId });
      manager.reconcile();
      await new Promise((resolve) => setTimeout(resolve, 50));
      conversations.flush();
      expect(await files()).toBe(0);
    });

    it('keeps files it cannot read or place', async () => {
      const directory = join(folder, 'conversations');
      await mkdir(directory);
      await writeFile(join(directory, 'bad.json'), '{');
      const orphan = { version: 1, hiveId: 'x', threadId: 'x', items: [], resume: {} };
      await writeFile(join(directory, 'x.x.json'), JSON.stringify(orphan));
      const manager = reopen(talking([]));
      manager.reconcile();
      expect(manager.list('x')).toEqual([]);
      const names = await readdir(directory);
      expect(names.some((name) => name.startsWith('bad.json.corrupt-'))).toBe(true);
      expect(names).toContain('x.x.json');
    });
  });

  it('reads attached files without asking, but only files the user picked', async () => {
    const secret = join(tmpdir(), 'elsewhere.txt');
    const turns: TurnOptions[] = [];
    const verdicts: string[] = [];
    const driver: AgentDriver = {
      transport: 'claude-agent-sdk',
      async *runTurn(options) {
        turns.push(options);
        const file = { callId: '1', summary: '', path: secret };
        verdicts.push(await options.check({ ...file, kind: 'read' }));
        verdicts.push(await options.check({ ...file, kind: 'edit' }));
        yield { type: 'text', text: 'ok' };
      },
    };
    const quiet = { session: () => {}, hives: () => {} };
    const drivers = { 'claude-agent-sdk': driver };
    const manager = new SessionManager(store, audit, drivers, gateway, conversations, quiet);
    expect(await say(manager, { files: [secret] })).toContain('重新选择');
    manager.allowFiles([secret]);
    expect(await say(manager, { text: '', files: [secret] })).toBeNull();
    await finished(manager);
    expect(turns[0]?.prompt).toContain(`- ${secret}`);
    expect(session(manager).items[0]).toMatchObject({ files: ['elsewhere.txt'] });
    await say(manager);
    await finished(manager);
    // 只对附上它的那条消息有效。
    expect(verdicts).toEqual(['allow', 'ask', 'ask', 'ask']);
  });

  it('collects thinking into one item until something else happens', async () => {
    const wait = Promise.withResolvers<void>();
    const driver: AgentDriver = {
      transport: 'claude-agent-sdk',
      async *runTurn() {
        yield { type: 'thinking', text: '\n\n' };
        yield { type: 'thinking-end' };
        yield { type: 'thinking', text: '\n\none' };
        yield { type: 'thinking-end' };
        yield { type: 'thinking', text: '\n\ntwo' };
        await wait.promise;
        yield { type: 'text', text: 'answer' };
        yield { type: 'thinking', text: 'cut off' };
        throw new Error('boom');
      },
    };
    const pushed: Session[] = [];
    const notify = { session: (one: Session) => void pushed.push(one), hives: () => {} };
    const drivers = { 'claude-agent-sdk': driver };
    const manager = new SessionManager(store, audit, drivers, gateway, conversations, notify);
    await say(manager);
    const thinking = { kind: 'thinking', text: 'one\n\ntwo' };
    await vi.waitFor(() =>
      expect(pushed.at(-1)?.items).toMatchObject([{}, { ...thinking, state: 'running' }]),
    );
    wait.resolve();
    await finished(manager);
    expect(session(manager).items).toMatchObject([
      { kind: 'user' },
      { ...thinking, state: 'done', seconds: expect.any(Number) },
      { kind: 'agent' },
      { kind: 'thinking', text: 'cut off', state: 'done' },
      { kind: 'error' },
    ]);
  });

  it('shows the answer while it is written, and drops one that starts over', async () => {
    const steps = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const driver: AgentDriver = {
      transport: 'claude-agent-sdk',
      async *runTurn({ signal }) {
        yield { type: 'writing', text: 'lost' };
        yield { type: 'thinking', text: 'again' };
        yield { type: 'writing', text: 'he' };
        await steps[0]?.promise;
        yield { type: 'text', text: 'hello' };
        yield { type: 'writing', text: 'half' };
        await steps[1]?.promise;
        signal.throwIfAborted();
      },
    };
    const pushed: Session[] = [];
    const notify = { session: (one: Session) => void pushed.push(one), hives: () => {} };
    const drivers = { 'claude-agent-sdk': driver };
    const manager = new SessionManager(store, audit, drivers, gateway, conversations, notify);
    await say(manager);
    const before = [{ kind: 'user' }, { kind: 'thinking', state: 'done' }];
    await vi.waitFor(() =>
      expect(pushed.at(-1)?.items).toMatchObject([...before, { text: 'he', writing: true }]),
    );
    const id = pushed.at(-1)?.items[2]?.id;
    steps[0]?.resolve();
    const done = { id, text: 'hello', writing: false };
    await vi.waitFor(() =>
      expect(session(manager).items).toMatchObject([...before, done, { text: 'half' }]),
    );
    manager.stop(beeId);
    steps[1]?.resolve();
    await finished(manager);
    expect(session(manager).items).toMatchObject([
      ...before,
      done,
      { text: 'half', writing: false },
    ]);
  });

  it('uses the effort set on the bot, until it is set back to default', async () => {
    const turns: TurnOptions[] = [];
    const driver: AgentDriver = {
      transport: 'claude-agent-sdk',
      async *runTurn(options) {
        turns.push(options);
        yield { type: 'text', text: 'ok' };
      },
    };
    const quiet = { session: () => {}, hives: () => {} };
    const drivers = { 'claude-agent-sdk': driver };
    const manager = new SessionManager(store, audit, drivers, gateway, conversations, quiet);
    const profile = {
      name: 'B',
      instructions: 'x',
      icon: 'cube' as const,
      runtimeId: 'claude-code',
      model: '',
    };
    for (const change of [{ effort: 'high' as const }, {}]) {
      await store.dispatch({
        type: 'bot.update',
        botId: beeId,
        profile: { ...profile, ...change },
      });
      await say(manager);
      await finished(manager);
    }
    expect(turns.map((turn) => turn.effort)).toEqual(['high', undefined]);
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
      const manager = new SessionManager(
        store,
        audit,
        { 'claude-agent-sdk': driver },
        gateway,
        conversations,
        {
          session: () => {},
          hives: () => {},
        },
      );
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
        effort: 'high',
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
      expect(await say(manager, { threadId: hiveId, images: [image] })).toBeNull();
      await finished(manager);
      expect(answer).toBe('built it');
      expect(texts(manager)).toEqual(['go', 'build', 'built it', 'all done']);
      const [lead, worker] = calls;
      expect(lead?.options).toMatchObject({ images: [image] });
      expect(lead?.options.effort).toBeUndefined();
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
