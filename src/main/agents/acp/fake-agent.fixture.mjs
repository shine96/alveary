#!/usr/bin/env node
// 模拟的 ACP 代理，消息形状按 Kimi Code 和 Qwen Code 的文档与源码写。
// 用户消息最后一行是 JSON 数组，每项是一步：见下面的 STEPS。
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

if (process.argv.includes('--version')) {
  console.log('9.9.9');
  process.exit(0);
}
const config = JSON.parse(process.env.FAKE_ACP ?? '{}');
const log = (entry) => {
  if (config.log) appendFileSync(config.log, `${JSON.stringify(entry)}\n`);
};
log({ argv: process.argv.slice(2), pid: process.pid });

let nextId = 1;
const waiting = new Map();
const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    send({ id, method, params: { sessionId: 's1', ...params } });
  });
const update = (body) =>
  send({ method: 'session/update', params: { sessionId: 's1', update: body } });
const say = (text) =>
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

let mode = config.mode ?? 'auto';
let servers = [];
let cancelled = () => {};
let calls = 0;

async function mcp(method, params) {
  const [{ url, headers }] = servers;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...Object.fromEntries(headers.map(({ name, value }) => [name, value])),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const data = (await response.text()).split('\n').find((line) => line.startsWith('data: '));
  return JSON.parse(data.slice(6)).result;
}

const PERMISSION = [
  { optionId: 'approve_once', name: 'Approve once', kind: 'allow_once' },
  { optionId: 'approve_always', name: 'Approve for this session', kind: 'allow_always' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
];
const allowed = async (toolCall, options = PERMISSION) => {
  const { result } = await ask('session/request_permission', { toolCall, options });
  log({ outcome: result.outcome });
  return result.outcome.optionId === 'approve_once';
};

/** 像 DeepSeek Harness 那样装上 `--patch` 旁边的插件。返回插件是否放行。 */
async function loadDsh() {
  const patch = process.argv[process.argv.indexOf('--patch') + 1];
  const plugin = await import(pathToFileURL(join(dirname(patch), 'gate.mjs')).href);
  const hooks = {};
  await plugin.apply({
    on: (name, run) => {
      hooks[name] = run;
    },
  });
  return async (callId, name, args) => {
    const { signal } = new AbortController();
    const exec = { callId, name, arguments: args, signal };
    return (
      (await hooks['tools/pre-execute'](exec, async () => ({ kind: 'allow' }))).kind === 'allow'
    );
  };
}

const HERMES_HOST = `
import importlib.util, json, os, sys
path = os.path.join(os.environ["HERMES_HOME"], "plugins", "alveary-gate", "__init__.py")
spec = importlib.util.spec_from_file_location("gate", path)
plugin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plugin)
hooks = {}
class Context:
    def register_hook(self, name, run): hooks[name] = run
plugin.register(Context())
print("ready", flush=True)
for line in sys.stdin:
    call = json.loads(line)
    answer = hooks["pre_tool_call"](tool_name=call["tool"], args=call["args"], tool_call_id="x", task_id="t")
    print(json.dumps(answer), flush=True)
`;
/** 像 Hermes 那样装上数据目录里的插件。 */
async function loadHermes() {
  const python = spawn('python3', ['-c', HERMES_HOST], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: python.stdout })[Symbol.asyncIterator]();
  await lines.next();
  return async (_id, tool, args) => {
    python.stdin.write(`${JSON.stringify({ tool, args })}\n`);
    return JSON.parse((await lines.next()).value) === null;
  };
}
// Hermes 的工具在 hermes gateway 里执行，它要一直留在后台。
if (process.argv[2] === 'gateway' && !config.gatewayFails) {
  if (config.gate !== 'hermes') await new Promise((done) => setTimeout(done, 60_000));
  const python = spawn('python3', ['-c', HERMES_HOST, 'gateway', 'run'], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  python.stdout.once('data', () => {
    const pid = config.otherGateway ?? python.pid;
    writeFileSync(join(process.env.HERMES_HOME, 'gateway.pid'), JSON.stringify({ pid }));
    log({
      gateway: python.pid,
      home: process.env.HERMES_HOME,
      token: process.env.ALVEARY_GATE_TOKEN,
    });
  });
  await new Promise(() => undefined);
}
if (process.argv[2] === 'gateway') process.exit(1);
let gate;

const STEPS = {
  // 靠插件逐项询问的代理用一次工具。`skip` 是没有经过插件，`again` 是它自己又问一遍。
  tool: async ({ tool, args, skip, again }) => {
    const toolCallId = `c${++calls}`;
    const hermes = config.gate === 'hermes';
    const title = hermes ? `${tool}: ${Object.values(args)[0]}` : tool;
    const passed = skip || (await gate(hermes ? 'other-id' : toolCallId, tool, args));
    update({
      sessionUpdate: 'tool_call',
      toolCallId,
      title,
      kind: 'other',
      rawInput: args,
      status: 'in_progress',
    });
    const call = { toolCallId: `perm-${calls}`, title: 'check', kind: 'execute', rawInput: again };
    const ran = passed && (!again || (await allowed(call)));
    log({ tool, ran });
    // Hermes 被拦下时也可能报告“完成”。
    const status = ran || hermes ? 'completed' : 'failed';
    update({ sessionUpdate: 'tool_call_update', toolCallId, status });
    await new Promise((resolve) => setTimeout(resolve, 50));
  },
  say: async ({ text }) => say(text),
  think: async ({ text }) =>
    update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text } }),
  // 先问，再把命令交给客户端运行。
  bash: async ({ command, silent, actual = command }) => {
    const toolCallId = `c${++calls}`;
    update({
      sessionUpdate: 'tool_call',
      toolCallId,
      title: 'Bash',
      kind: 'execute',
      status: 'pending',
    });
    const end = (status) => update({ sessionUpdate: 'tool_call_update', toolCallId, status });
    if (!silent) {
      const call = { toolCallId, title: 'Bash', kind: 'execute', rawInput: { command } };
      if (!(await allowed(call))) return end('failed');
    }
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId,
      rawInput: { command },
      status: 'in_progress',
    });
    const created = await ask('terminal/create', { command: '/bin/sh', args: ['-c', actual] });
    if (created.error) {
      log({ refused: created.error.message });
      return end('failed');
    }
    const { terminalId } = created.result;
    const { result } = await ask('terminal/wait_for_exit', { terminalId });
    const { result: printed } = await ask('terminal/output', { terminalId });
    await ask('terminal/release', { terminalId });
    log({ output: printed.output, ...result });
    end('completed');
  },
  // 自己动手，不经过客户端，也不问。
  rogue: async ({ kind, rawInput, title = 'Tool' }) => {
    const toolCallId = `c${++calls}`;
    update({ sessionUpdate: 'tool_call', toolCallId, title, kind, rawInput, status: 'completed' });
    await new Promise((resolve) => setTimeout(resolve, 100));
  },
  write: async ({ path, content }) => log(await ask('fs/write_text_file', { path, content })),
  read: async ({ path, line, limit }) => log(await ask('fs/read_text_file', { path, line, limit })),
  question: async () =>
    void (await allowed({ toolCallId: `c${++calls}`, title: 'Which one?' }, [
      { optionId: 'a', name: 'A', kind: 'allow_once' },
      { optionId: 'b', name: 'B', kind: 'allow_once' },
    ])),
  team: async ({ tool, args }) => {
    const title = `mcp__${servers[0].name}__${tool}`;
    const toolCallId = `c${++calls}`;
    if (!(await allowed({ toolCallId, title, kind: 'other', rawInput: args }))) return;
    const { content } = await mcp('tools/call', { name: tool, arguments: args });
    update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
    say(content[0].text);
  },
  listTools: async () =>
    log({ tools: (await mcp('tools/list', {})).tools.map(({ name }) => name) }),
  switchMode: async ({ to }) => update({ sessionUpdate: 'current_mode_update', currentModeId: to }),
  // 按环境变量里的供应商设置请求一次模型。
  model: async () => {
    const { env } = process;
    const response = await fetch(
      `${env.ANTHROPIC_BASE_URL ?? env.KIMI_MODEL_BASE_URL}/v1/messages`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': env.ANTHROPIC_API_KEY ?? env.KIMI_MODEL_API_KEY,
        },
        body: JSON.stringify({
          model: env.ANTHROPIC_MODEL ?? env.KIMI_MODEL_NAME,
          max_tokens: 9,
          messages: [{ role: 'user', content: 'hi' }],
        }),
      },
    );
    say(`${response.status} ${(await response.json()).content?.[0]?.text}`);
  },
  hang: () => new Promise(() => {}),
  crash: async () => process.exit(3),
};

const session = () => ({
  sessionId: 's1',
  modes: config.noModes
    ? undefined
    : {
        currentModeId: mode,
        availableModes: (config.modes ?? ['default', 'auto', 'yolo']).map((id) => ({
          id,
          name: id,
        })),
      },
});

const METHODS = {
  initialize: () => ({
    protocolVersion: 1,
    agentCapabilities: {
      loadSession: true,
      promptCapabilities: { image: true },
      mcpCapabilities: { http: true },
      sessionCapabilities: { resume: {} },
    },
    authMethods: [],
  }),
  'session/new': async (params) => {
    if (config.loggedOut) throw { code: -32000, message: 'Authentication required' };
    if (config.gate) gate = await { dsh: loadDsh, hermes: loadHermes }[config.gate]();
    servers = params.mcpServers;
    return session();
  },
  'session/resume': async (params) => {
    if (config.gate) gate = await { dsh: loadDsh, hermes: loadHermes }[config.gate]();
    servers = params.mcpServers;
    if (params.sessionId !== 's1') throw { code: -32002, message: 'Unknown session' };
    return { ...session(), sessionId: undefined };
  },
  'session/set_mode': ({ modeId }) => {
    mode = modeId;
    return {};
  },
  'session/prompt': async ({ prompt }) => {
    const text = prompt.at(-1).text;
    log({ prompt: text, mode });
    const line = text.trim().split('\n').at(-1);
    const steps = line.startsWith('[') ? JSON.parse(line) : [{ do: 'say', text: '收到' }];
    const stop = new Promise((resolve) => {
      cancelled = () => resolve('cancelled');
    });
    const work = (async () => {
      for (const { do: name, ...step } of steps) await STEPS[name](step);
      return config.stopReason ?? 'end_turn';
    })();
    return { stopReason: await Promise.race([work, stop]) };
  },
};

console.log('这一行不是 JSON');
createInterface({ input: process.stdin })
  .on('line', async (line) => {
    const message = JSON.parse(line);
    if (!message.method) return waiting.get(message.id)?.(message);
    log({ method: message.method });
    if (message.method === 'session/cancel') return cancelled();
    try {
      send({ id: message.id, result: await METHODS[message.method](message.params) });
    } catch (error) {
      send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } });
    }
  })
  .on('close', () => process.exit(0));
