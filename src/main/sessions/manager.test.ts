import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session } from '@shared/session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentDriver, ToolRequest } from '../agents/driver';
import { AuditLog } from '../hives/audit-log';
import { HiveStore } from '../hives/store';
import { SessionManager } from './manager';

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
      { session: () => {}, hives: () => {} },
    );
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

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'alveary-sessions-'));
    audit = new AuditLog(join(folder, 'audit.jsonl'));
    store = new HiveStore(join(folder, 'hives.json'), audit, () => true);
    executed = [];
    const created = await store.dispatch({ type: 'hive.create', name: 'H', goal: '', folder });
    hiveId = created.ok ? created.hiveId : '';
    await store.dispatch({
      type: 'bee.add',
      hiveId,
      profile: {
        name: 'B',
        role: 'R',
        instructions: '',
        icon: 'cube',
        runtimeId: 'claude-code',
        model: '',
      },
    });
    beeId = store.snapshot.hives[0]?.bees[0]?.id ?? '';
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('waits for the user, then runs only what was allowed, and audits both', async () => {
    const manager = start([run('make'), run('make install')]);
    expect(manager.send(hiveId, beeId, 'go')).toBeNull();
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
    manager.send(hiveId, beeId, 'go');
    await finished(manager);
    expect(executed).toEqual([]);
    expect(session(manager).items.map((item) => item.kind)).toEqual(['user', 'tool']);
    expect(session(manager).items[1]).toMatchObject({ state: 'denied' });
  });

  it('pausing the hive stops a session that is waiting for approval', async () => {
    const manager = start([run('make')]);
    manager.send(hiveId, beeId, 'go');
    const id = await pending(manager);
    await store.dispatch({ type: 'hive.setPaused', hiveId, paused: true });
    manager.reconcile();
    await finished(manager);
    manager.answer(id, true);
    expect(executed).toEqual([]);
    expect(manager.send(hiveId, beeId, 'again')).toContain('已暂停');
  });

  it('refuses agents that are not wired up yet', async () => {
    const [bee] = store.snapshot.hives[0]?.bees ?? [];
    if (!bee) throw new Error('No bee');
    const { name, role, instructions, icon, model } = bee;
    const profile = { name, role, instructions, icon, model, runtimeId: 'codex' };
    await store.dispatch({ type: 'bee.update', hiveId, beeId, profile });
    expect(start([]).send(hiveId, beeId, 'go')).toContain('Codex 还没有接入');
  });
});
