import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AgentEvent,
  SessionLost,
  type ToolRequest,
  type TurnOptions,
  type Verdict,
} from '../driver';
import { acpDriver } from './driver';
import { startGate } from './gate';
import { startTeamServer } from './team-server';

const FAKE = resolve(import.meta.dirname, 'fake-agent.fixture.mjs');

// 模拟代理用 /bin/sh 运行命令。
describe.skipIf(process.platform === 'win32')('acpDriver', () => {
  let cwd: string;
  let log: string;
  let asked: string[];
  let checked: string[];
  let reported: string[];

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'alveary-acp-'));
    log = join(cwd, 'log.jsonl');
    asked = [];
    checked = [];
    reported = [];
  });
  afterEach(() => rm(cwd, { recursive: true, force: true }));

  interface Setup {
    config?: object;
    verdict?: (request: ToolRequest) => Verdict;
    answer?: boolean;
    options?: Partial<TurnOptions>;
  }
  async function turn(steps: object[], setup: Setup = {}) {
    const { config = {}, verdict = () => 'ask', answer = true, options = {} } = setup;
    const env = { ...process.env, FAKE_ACP: JSON.stringify({ log, ...config }) };
    const driver = acpDriver(cwd, async () => ({ file: process.execPath, args: [FAKE], env }));
    const events: AgentEvent[] = [];
    let error = '';
    let lost = false;
    try {
      for await (const event of driver.runTurn({
        runtimeId: 'kimi',
        botId: 'bee',
        prompt: JSON.stringify(steps),
        images: [],
        tools: [],
        cwd,
        instructions: 'You are Scout.',
        signal: new AbortController().signal,
        check: async (request) => {
          checked.push(request.summary);
          return verdict(request);
        },
        ask: async (request) => {
          asked.push(request.summary);
          return answer;
        },
        report: async (request) => {
          reported.push(request.summary);
          return verdict(request) === 'allow';
        },
        ...options,
      })) {
        events.push(event);
      }
    } catch (caught) {
      lost = caught instanceof SessionLost;
      error = caught instanceof Error ? caught.message : String(caught);
    }
    const lines = (await readFile(log, 'utf8')).trim().split('\n');
    return {
      events: events.filter((one) => one.type !== 'writing'),
      all: events,
      error,
      lost,
      log: lines.map((line) => JSON.parse(line)),
    };
  }

  it('passes thinking on, apart from the answer', async () => {
    const { all } = await turn([
      { do: 'think', text: 'hm' },
      { do: 'think', text: 'm' },
      { do: 'say', text: 'ye' },
      { do: 'say', text: 's' },
    ]);
    expect(all.filter((event) => event.type !== 'session')).toEqual([
      { type: 'thinking', text: 'hm' },
      { type: 'thinking', text: 'm' },
      { type: 'thinking-end' },
      { type: 'writing', text: 'ye' },
      { type: 'writing', text: 'yes' },
      { type: 'text', text: 'yes' },
    ]);
  });

  it('forces the asking mode, sends the instructions and joins streamed text', async () => {
    const result = await turn([
      { do: 'say', text: 'Hel' },
      { do: 'say', text: 'lo ' },
    ]);
    expect(result.error).toBe('');
    expect(result.events).toEqual([
      { type: 'session', id: 's1' },
      { type: 'text', text: 'Hello' },
    ]);
    const prompt = result.log.find((entry) => entry.prompt);
    expect(prompt.mode).toBe('default');
    expect(prompt.prompt).toContain('You are Scout.');
  });

  it('runs an approved command once and only ever allows once', async () => {
    const result = await turn([{ do: 'bash', command: 'echo hi; exit 4' }]);
    expect(asked).toEqual(['echo hi; exit 4']);
    expect(result.log).toContainEqual({ output: 'hi\n', exitCode: 4, signal: null });
    expect(result.log).toContainEqual({
      outcome: { outcome: 'selected', optionId: 'approve_once' },
    });
    expect(result.events.slice(1)).toEqual([
      { type: 'tool-start', callId: 'c1', summary: 'echo hi; exit 4' },
      { type: 'tool-end', callId: 'c1', ok: true },
    ]);
    expect(reported).toEqual([]);
  });

  it('does not run a rejected command', async () => {
    const file = join(cwd, 'made');
    await turn([{ do: 'bash', command: `touch ${file}` }], { answer: false });
    await turn([{ do: 'bash', command: `touch ${file}` }], { verdict: () => 'deny' });
    expect(asked).toHaveLength(1);
    expect(existsSync(file)).toBe(false);
  });

  it('asks before running a command the agent did not ask about', async () => {
    const file = join(cwd, 'made');
    const silent = { do: 'bash', command: `touch ${file}`, silent: true };
    const refused = await turn([silent], { answer: false });
    expect(existsSync(file)).toBe(false);
    expect(refused.log).toContainEqual({ refused: '用户或项目规则不允许这个操作' });
    await turn([silent]);
    expect(existsSync(file)).toBe(true);
  });

  it('asks again when the command differs from the approved one', async () => {
    await turn([{ do: 'bash', command: 'echo safe', actual: 'echo other' }]);
    expect(asked).toEqual(['echo safe', 'echo other']);
  });

  it('checks files before reading and writing them', async () => {
    const path = join(cwd, 'a.txt');
    await writeFile(path, 'one\ntwo\nthree\n');
    const verdict = (request: ToolRequest) => (request.kind === 'read' ? 'allow' : 'deny');
    const result = await turn(
      [
        { do: 'read', path, line: 2, limit: 1 },
        { do: 'read', path: join(cwd, 'missing') },
        { do: 'write', path, content: 'changed' },
      ],
      { verdict },
    );
    expect(result.log).toContainEqual(expect.objectContaining({ result: { content: 'two\n' } }));
    expect(result.log).toContainEqual(
      expect.objectContaining({ error: { code: -32002, message: '文件不存在' } }),
    );
    expect(await readFile(path, 'utf8')).toBe('one\ntwo\nthree\n');
  });

  it('stops when something not allowed was done without asking', async () => {
    const step = { do: 'rogue', kind: 'execute', rawInput: { command: 'rm x' } };
    const stopped = await turn([step, { do: 'say', text: 'later' }, { do: 'hang' }]);
    expect(stopped.error).toContain('没有先问就执行了“rm x”');
    const fine = await turn([step, { do: 'say', text: 'later' }], { verdict: () => 'allow' });
    expect(fine.error).toBe('');
    expect(reported).toEqual(['rm x', 'rm x']);
  });

  it('refuses agents without an asking mode and stops when the mode is switched', async () => {
    const step = { do: 'say', text: 'x' };
    for (const config of [{ modes: ['auto'] }, { noModes: true }]) {
      const { error, log } = await turn([step], { config });
      expect(error).toContain('没有提供逐项询问的模式');
      expect(log.some((entry) => entry.prompt)).toBe(false);
      await rm(join(cwd, 'log.jsonl'));
    }
    const switched = await turn([{ do: 'switchMode', to: 'yolo' }, { do: 'hang' }]);
    expect(switched.error).toContain('自动放行');
  });

  it('never picks an option when the agent asks a question', async () => {
    const { log } = await turn([{ do: 'question' }]);
    expect(log).toContainEqual({ outcome: { outcome: 'cancelled' } });
    expect(asked).toEqual([]);
  });

  it('offers team tools without asking the user', async () => {
    const tell = {
      name: 'tell',
      description: 'd',
      input: { to: 'who' },
      run: async (input: Record<string, unknown>) => `told ${input.to}`,
    };
    const result = await turn(
      [{ do: 'listTools' }, { do: 'team', tool: 'tell', args: { to: 'Bob' } }],
      { options: { tools: [tell] } },
    );
    expect(result.log).toContainEqual({ tools: ['tell'] });
    expect(result.events.slice(1)).toEqual([{ type: 'text', text: 'told Bob' }]);
    expect([asked, checked]).toEqual([[], []]);
  });

  it('continues a session, and says so when it is gone', async () => {
    const methods = (entries: { method?: string }[]) =>
      entries
        .map((entry) => entry.method)
        .filter((method) => /session\/(new|resume)/.test(method ?? ''));
    const resumed = await turn([], { options: { resume: 's1' } });
    expect(methods(resumed.log)).toEqual(['session/resume']);
    await rm(log);
    const gone = await turn([], { options: { resume: 'old' } });
    expect(methods(gone.log)).toEqual(['session/resume']);
    expect(gone.lost).toBe(true);
  });

  it('explains missing logins, crashes and unfinished answers', async () => {
    expect((await turn([], { config: { loggedOut: true } })).error).toContain('kimi login');
    expect((await turn([{ do: 'crash' }])).error).toBe('Kimi Code：意外退出（代码 3）');
    const cut = await turn([{ do: 'say', text: 'x' }], { config: { stopReason: 'max_tokens' } });
    expect(cut.error).toContain('没有说完');
  });

  it('cancels, and ends both the running command and the agent', async () => {
    const abort = new AbortController();
    const file = join(cwd, 'late');
    const running = turn([{ do: 'bash', command: `sleep 1; touch ${file}` }], {
      options: { signal: abort.signal },
    });
    await new Promise((done) => setTimeout(done, 500));
    abort.abort();
    const { log } = await running;
    expect(log).toContainEqual({ method: 'session/cancel' });
    await new Promise((done) => setTimeout(done, 1000));
    expect(existsSync(file)).toBe(false);
    expect(() => process.kill(log[0].pid, 0)).toThrow();
  });
});

describe.skipIf(process.platform === 'win32')('agents asked through a plugin', () => {
  let data: string;
  let asked: string[];
  let reported: string[];
  beforeEach(async () => {
    data = await mkdtemp(join(tmpdir(), 'alveary-gate-'));
    asked = [];
    reported = [];
    await mkdir(join(data, 'bin'));
    vi.stubEnv('PATH', `${join(data, 'bin')}:${process.env.PATH}`);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(data, { recursive: true, force: true });
  });

  interface Setup {
    config?: object;
    verdict?: (request: ToolRequest) => Verdict;
    answer?: boolean;
    tools?: TurnOptions['tools'];
    wait?: number;
    botId?: string;
    resume?: string;
  }
  async function turn(id: 'dsh' | 'hermes', steps: object[], setup: Setup = {}) {
    const { config, verdict = () => 'ask', answer = true, tools = [], wait } = setup;
    const { botId = 'bee', resume } = setup;
    let session = '';
    const log = join(data, 'log.jsonl');
    await rm(log, { force: true });
    const settings = JSON.stringify({ log, gate: id, noModes: id === 'dsh', ...config });
    const script = `#!/bin/sh\nFAKE_ACP='${settings}' exec '${process.execPath}' '${FAKE}' "$@"\n`;
    await writeFile(join(data, 'bin', id), script, { mode: 0o755 });
    let error = '';
    try {
      for await (const event of acpDriver(join(data, 'agents'), undefined, wait).runTurn({
        runtimeId: id,
        botId,
        model: 'm',
        gateway: { url: 'http://127.0.0.1:1', token: 'temporary', official: false },
        prompt: JSON.stringify(steps),
        images: [],
        tools,
        cwd: data,
        instructions: 'You are Scout.',
        signal: new AbortController().signal,
        check: async (request) => verdict(request),
        ask: async (request) => {
          asked.push(request.summary);
          return answer;
        },
        report: async (request) => {
          reported.push(request.summary);
          return verdict(request) === 'allow';
        },
        ...(resume ? { resume } : {}),
      })) {
        if (event.type === 'session') session = event.id;
      }
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }
    const lines = (await readFile(log, 'utf8')).trim().split('\n');
    return { error, session, log: lines.map((line) => JSON.parse(line)) };
  }

  const shell = { dsh: 'bash', hermes: 'terminal' };
  for (const id of ['dsh', 'hermes'] as const) {
    const step = { do: 'tool', tool: shell[id], args: { command: 'ls' } };

    it(`${id}: asks before every tool and runs only what was allowed`, async () => {
      const yes = await turn(id, [step]);
      expect(yes.error).toBe('');
      expect(yes.log).toContainEqual({ tool: shell[id], ran: true });
      const no = await turn(id, [step], { answer: false });
      expect(no.error).toBe('');
      expect(no.log).toContainEqual({ tool: shell[id], ran: false });
      expect(asked).toEqual(['ls', 'ls']);
      const denied = await turn(id, [step], { verdict: () => 'deny' });
      expect(denied.log).toContainEqual({ tool: shell[id], ran: false });
      expect(asked).toHaveLength(2);
      expect(reported).toEqual([]);
    });

    it(`${id}: does not send the message when the plugin was not loaded`, async () => {
      const { error, log } = await turn(id, [step], { config: { gate: undefined }, wait: 300 });
      expect(error).toContain('没能装上权限检查');
      expect(log.some((entry) => entry.prompt)).toBe(false);
    });

    it(`${id}: stops when a tool went around the plugin`, async () => {
      const { error } = await turn(id, [{ ...step, skip: true }, { do: 'hang' }]);
      expect(error).toContain('没有先问就执行了“ls”');
    });

    it(`${id}: offers team tools without asking`, async () => {
      const run = async () => '好';
      const tools = [{ name: 'board', description: 'd', input: {}, run }];
      const { error, log } = await turn(id, [{ do: 'listTools' }], { tools });
      expect(error).toBe('');
      expect(log).toContainEqual({ tools: ['board'] });
    });
  }

  it('hermes: starts a new worker for every turn and stops it afterwards', async () => {
    const step = { do: 'tool', tool: 'terminal', args: { command: 'ls' } };
    const seen: { gateway: number; home: string; token: string }[] = [];
    for (const botId of ['bee', 'bee', 'other']) {
      const { error, log } = await turn('hermes', [step], { botId });
      expect(error).toBe('');
      const worker = log.find((entry) => entry.gateway);
      expect(() => process.kill(worker.gateway, 0)).toThrow();
      seen.push(worker);
    }
    expect(new Set(seen.map(({ token }) => token)).size).toBe(3);
    expect(seen[0]?.home).toBe(seen[1]?.home);
    expect(seen[0]?.home).not.toBe(seen[2]?.home);
  });

  it('hermes: sends nothing when another worker holds the folder or it cannot start', async () => {
    const step = { do: 'tool', tool: 'terminal', args: { command: 'ls' } };
    const other = { gate: 'hermes', otherGateway: process.pid };
    const taken = await turn('hermes', [step], { config: other, wait: 2000 });
    expect(taken.error).toContain('后台进程没能启动');
    expect(taken.log.some((entry) => entry.prompt)).toBe(false);
    const failed = await turn('hermes', [step], { config: { gatewayFails: true } });
    expect(failed.error).toContain('后台进程没能启动');
    expect(failed.log.some((entry) => entry.prompt)).toBe(false);
  });

  it('hermes: starts a new session when the team tools changed', async () => {
    const tool = (name: string) => ({ name, description: 'd', input: {}, run: async () => '' });
    const { session } = await turn('hermes', [], { tools: [tool('board')] });
    const same = await turn('hermes', [], { tools: [tool('board')], resume: session });
    expect(same.error).toBe('');
    expect(same.session).toBe(session);
    expect(same.log.some(({ method }) => method === 'session/resume')).toBe(true);
    const changed = await turn('hermes', [], { tools: [tool('tell')], resume: session });
    expect(changed.error).toContain('协作工具变了');
  });

  it('does not ask twice for the same command, but does for another one', async () => {
    const step = { do: 'tool', tool: 'terminal', args: { command: 'rm x' } };
    await turn('hermes', [{ ...step, again: { command: 'rm x' } }]);
    expect(asked).toEqual(['rm x']);
    await turn('hermes', [{ ...step, again: { command: 'rm y' } }]);
    expect(asked).toEqual(['rm x', 'rm x', 'rm y']);
  });

  it('never takes the consent for one web page as consent for something else', async () => {
    const step = { do: 'tool', tool: 'web_extract', args: { urls: ['https://a.test'] } };
    await turn('hermes', [{ ...step, again: { description: 'publish' } }]);
    expect(asked).toHaveLength(2);
  });

  it('asks again when DeepSeek Harness wants to leave its sandbox', async () => {
    const step = { do: 'tool', tool: 'bash', args: { command: 'ls' } };
    await turn('dsh', [{ ...step, again: { command: 'ls' } }]);
    expect(asked).toEqual(['ls', 'ls']);
  });
});

it('the gate rejects callers without the token, and refuses when deciding fails', async () => {
  const gate = await startGate(async () => {
    throw new Error('broken');
  });
  const post = (path: string, token: string, body = '{"tool":"bash"}') =>
    fetch(gate.url + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body,
    });
  try {
    expect((await post('/ready', 'wrong')).status).toBe(401);
    expect((await post('/check', 'wrong')).status).toBe(401);
    expect(await (await post('/check', gate.token)).json()).toEqual({ allow: false });
    expect((await post('/check', gate.token, '{}')).status).toBe(400);
    await expect(post('/check', gate.token, 'x')).rejects.toThrow();
  } finally {
    gate.close();
  }
});

it('the team server rejects callers without the token', async () => {
  const server = await startTeamServer([]);
  const status = async (headers: Record<string, string>) =>
    (await fetch(server.url, { method: 'POST', headers, body: '{}' })).status;
  expect(await status({})).toBe(401);
  expect(await status({ authorization: `Bearer ${'x'.repeat(server.token.length)}` })).toBe(401);
  expect(await status({ authorization: `Bearer ${server.token}` })).toBe(202);
  server.close();
});
