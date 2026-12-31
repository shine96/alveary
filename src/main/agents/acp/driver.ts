import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { RUNTIMES } from '@shared/agents';
import {
  type AgentDriver,
  type AgentEvent,
  SessionLost,
  type ToolRequest,
  type TurnOptions,
} from '../driver';
import { killTree, stopTree } from '../process';
import { AcpConnection, asObject, type Json, RpcError } from './connection';
import { type Gate, type GateCall, startGate } from './gate';
import { type Command, GATED, prepare, shortId } from './launch';
import { startTeamServer, type TeamServer } from './team-server';
import { commandLine, Terminals } from './terminals';
import {
  describeTool,
  isTeamCall,
  isTeamTool,
  mergeCall,
  type ToolCall,
  toRequests,
} from './tools';

const PROTOCOL_VERSION = 1;
const AUTH_REQUIRED = -32000;
const START_TIMEOUT_MS = 60_000;
const GATE_TIMEOUT_MS = 15_000;
/** 后台进程平时要几秒，装好后第一次启动实测过 40 秒。 */
const WORKER_TIMEOUT_MS = 90_000;
const CANCEL_GRACE_MS = 3_000;
/** 每次都问的模式。四家都叫这个名字。 */
const ASK_MODE = 'default';

const STOPPED: Record<string, string> = {
  max_tokens: '回答超过了模型的长度上限，没有说完',
  max_turn_requests: '请求模型的次数到了上限，没有做完',
  refusal: '模型拒绝了这个请求',
};

/** 这些内置工具不一定会来问，或者里面的操作我们看不到。 */
const HOUSE_RULES =
  '不要使用你内置的网页工具和子代理，用了会被立刻停下。需要访问网络时运行终端命令，需要分工时用协作工具。';

type Runtime = (typeof RUNTIMES)[number];

/**
 * Hermes 把协作工具固定在会话里，工具变了要新开会话，例如切换了编排和蜂巢模式。
 * 所以把工具的标记附在会话 id 后面。
 */
function toolMark({ runtimeId, tools }: TurnOptions): string {
  if (runtimeId !== 'hermes') return '';
  return `#${shortId(JSON.stringify(tools.map((tool) => [tool.name, tool.description, tool.input])))}`;
}

/** 一轮执行。每轮启动一个新进程，结束后关闭，下一轮用会话 id 接着说。 */
class Turn {
  readonly #events: AgentEvent[] = [];
  #wake = Promise.withResolvers<void>();
  #done = false;
  #failure: Error | undefined;

  readonly #terminals = new Terminals();
  readonly #calls = new Map<string, ToolCall>();
  readonly #announced = new Set<string>();
  /** 已经判断过的调用，包括被拒绝的。 */
  readonly #settled = new Set<string>();
  /** 用户或规则刚刚允许、代理还没来执行的命令和文件改动。每项只能用一次。 */
  readonly #cleared: { callId: string; key: string }[] = [];
  /** 经过我们执行的命令和文件操作。 */
  readonly #performed = new Set<string>();
  readonly #checks: Promise<void>[] = [];
  #sessionId = '';
  /** 恢复会话时代理会重放历史，发出新消息之前的内容都不要。 */
  #live = false;
  #over = false;
  #text = '';
  #thinking = false;
  /** 插件问过、代理还没有报告结束的工具。不允许的也算，插件已经拦下了。 */
  readonly #judged: Pick<GateCall, 'id' | 'tool'>[] = [];
  /** 代理又问了一遍的确认，不重复显示。 */
  readonly #repeated = new Set<string>();
  #messageId: unknown;

  constructor(
    private readonly runtime: Runtime,
    private readonly command: Command,
    private readonly options: TurnOptions,
    private readonly team: TeamServer | undefined,
    private readonly gate: Gate | undefined,
    private readonly gateTimeout: number,
  ) {}

  async *run(): AsyncGenerator<AgentEvent> {
    const work = this.#work()
      .catch((error: unknown) => {
        this.#failure ??= error instanceof Error ? error : new Error(String(error));
      })
      .finally(() => {
        this.#done = true;
        this.#wake.resolve();
      });
    try {
      while (true) {
        const event = this.#events.shift();
        if (event) yield event;
        else if (this.#done) break;
        else {
          await this.#wake.promise;
          this.#wake = Promise.withResolvers();
        }
      }
      await work;
      if (this.#failure && !this.options.signal.aborted) throw this.#failure;
    } finally {
      this.#terminals.killAll();
    }
  }

  #emit(event: AgentEvent): void {
    this.#events.push(event);
    this.#wake.resolve();
  }

  async #work(): Promise<void> {
    const { options, command } = this;
    options.signal.throwIfAborted();
    if (options.resume && !options.resume.endsWith(toolMark(options))) {
      throw new SessionLost('协作工具变了');
    }
    const settings = {
      cwd: options.cwd,
      env: command.env,
      detached: process.platform !== 'win32',
      windowsHide: true,
    };
    const { background } = command;
    const worker =
      background && spawn(command.file, background.args, { ...settings, stdio: 'ignore' });
    try {
      if (worker && background) await this.#startWorker(worker, background.pidFile);
      await this.#talk(spawn(command.file, command.args, { ...settings, stdio: 'pipe' }));
    } catch (error) {
      throw this.#explain(this.#failure ?? error);
    } finally {
      if (worker) await stopTree(worker);
    }
  }

  /**
   * 等后台进程报到，并确认占住数据目录的就是它。
   * 不然 `hermes acp` 会连上别的后台进程，那里的插件不归这一轮管。
   */
  async #startWorker(worker: ChildProcess, pidFile: string): Promise<void> {
    const { signal } = this.options;
    const exited = new Promise<never>((_, reject) => {
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('后台进程没能启动')));
      signal.addEventListener('abort', () => reject(new Error('已停下')), { once: true });
    });
    exited.catch(() => undefined);
    const pid = this.gate && (await Promise.race([this.#waitForGate(this.gate), exited]));
    const deadline = Date.now() + this.gateTimeout;
    while (true) {
      const text = await readFile(pidFile, 'utf8').catch(() => '');
      if (pid && Number(/"pid":\s*(\d+)/.exec(text)?.[1]) === pid) return;
      if (Date.now() > deadline) throw new Error('后台进程没能启动');
      await Promise.race([setTimeout(50), exited]);
    }
  }

  async #talk(child: ChildProcessWithoutNullStreams): Promise<void> {
    const { options } = this;
    const connection = new AcpConnection(child, {
      request: (method, params) => this.#onRequest(method, params),
      notification: (method, params) => {
        if (method === 'session/update') this.#onUpdate(asObject(params.update));
      },
    });

    const stopped = Promise.withResolvers<never>();
    // 没有人等它的时候也不能算未处理的错误。
    stopped.promise.catch(() => undefined);
    this.#stop = (error) => {
      this.#failure ??= error;
      stopped.reject(error);
    };
    let prompting: Promise<Json> | undefined;
    const abort = () => {
      this.#terminals.killAll();
      if (this.#live) connection.notify('session/cancel', { sessionId: this.#sessionId });
      this.#stop(new Error('已停下'));
    };
    options.signal.addEventListener('abort', abort, { once: true });
    try {
      await Promise.race([
        this.#openSession(connection),
        stopped.promise,
        setTimeout(START_TIMEOUT_MS, undefined, { ref: false }).then(() => {
          throw new Error('启动超时');
        }),
      ]);
      this.#live = true;
      prompting = connection.request('session/prompt', {
        sessionId: this.#sessionId,
        prompt: this.#prompt(),
      });
      const { stopReason } = await Promise.race([prompting, stopped.promise]);
      this.#flushText();
      await Promise.all(this.#checks);
      if (this.#failure) throw this.#failure;
      const problem = STOPPED[String(stopReason)];
      if (problem) throw new Error(problem);
    } catch (error) {
      // 给代理一点时间收尾，好把会话存下来。
      if (options.signal.aborted && prompting) {
        await Promise.race([
          prompting.catch(() => undefined),
          setTimeout(CANCEL_GRACE_MS, undefined, { ref: false }),
        ]);
      }
      throw error;
    } finally {
      this.#over = true;
      options.signal.removeEventListener('abort', abort);
      const exited = new Promise<void>((done) => child.once('close', () => done()));
      const running = child.exitCode === null && child.signalCode === null && child.pid;
      child.stdin.end();
      if (running) {
        // 正常情况下关掉输入它就会退出，没有退出再强制结束。
        const force = this.#failure !== undefined || options.signal.aborted;
        if (force) killTree(child);
        const inTime = await Promise.race([
          exited.then(() => true),
          setTimeout(CANCEL_GRACE_MS, false, { ref: false }),
        ]);
        if (!inTime) killTree(child, 'SIGKILL');
      }
    }
  }

  #stop: (error: Error) => void = () => undefined;

  #explain(error: unknown): Error {
    if (error instanceof SessionLost) return error;
    const { name, login } = this.runtime;
    if (error instanceof RpcError && error.code === AUTH_REQUIRED) {
      return new Error(`${name} 还没有登录。${login ?? '请先在终端里登录'}，然后重试`);
    }
    const text = error instanceof Error ? error.message : String(error);
    // DeepSeek Harness 没有登录时不用上面的错误码。
    if (login && /no api key/i.test(text))
      return new Error(`${name} 还没有登录。${login}，然后重试`);
    return new Error(text.startsWith(name) ? text : `${name}：${text}`);
  }

  #capabilities: Json = {};

  async #openSession(connection: AcpConnection): Promise<void> {
    const { options } = this;
    const resume = options.resume?.slice(0, -toolMark(options).length || undefined);
    const hello = await connection.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      // 声明这两项后，代理会把读写文件和运行命令交给我们，规则在执行之前就能生效。
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: true },
      clientInfo: { name: 'alveary', title: 'Alveary', version: '1' },
    });
    if (hello.protocolVersion !== PROTOCOL_VERSION) {
      throw new Error('ACP 版本不兼容，请更新 Alveary 或代理');
    }
    this.#capabilities = asObject(hello.agentCapabilities);
    const session = asObject(this.#capabilities.sessionCapabilities);
    if (options.images.length > 0 && !asObject(this.#capabilities.promptCapabilities).image) {
      throw new Error('不支持图片，请去掉图片再发送');
    }
    // Hermes 支持，但没有声明。
    const http = asObject(this.#capabilities.mcpCapabilities).http || this.runtime.id === 'hermes';
    if (this.team && !http) {
      throw new Error('不支持 HTTP 形式的 MCP，不能和其他 Bot 协作，只能单独对话');
    }
    const params = {
      cwd: options.cwd,
      mcpServers: this.team
        ? [
            {
              type: 'http',
              name: this.team.name,
              url: this.team.url,
              headers: [{ name: 'Authorization', value: `Bearer ${this.team.token}` }],
            },
          ]
        : [],
      ...(session.systemPrompt
        ? {
            systemPrompt: {
              mode: 'append',
              content: [{ type: 'text', text: `${options.instructions}\n\n${HOUSE_RULES}` }],
            },
          }
        : {}),
    };

    const method = session.resume
      ? 'session/resume'
      : this.#capabilities.loadSession
        ? 'session/load'
        : undefined;
    let opened: Json | undefined;
    if (resume && !method) throw new SessionLost('不支持接着上次的会话');
    if (resume && method) {
      try {
        opened = await connection.request(method, { sessionId: resume, ...params });
        this.#sessionId = resume;
      } catch (error) {
        if (error instanceof RpcError && error.code === AUTH_REQUIRED) throw error;
        // 不是代理回的错，就是连接断了。
        if (!(error instanceof RpcError)) throw error;
        throw new SessionLost(error.message);
      }
    }
    if (!opened) {
      opened = await connection.request('session/new', params);
      this.#sessionId = String(opened.sessionId ?? '');
      if (!this.#sessionId) throw new Error('没有返回会话 id');
    }
    if (this.gate) await this.#waitForGate(this.gate);
    await this.#askForEverything(connection, opened);
    this.#emit({ type: 'session', id: this.#sessionId + toolMark(this.options) });
  }

  /** 插件没装上时代理不会报错，只是不再来问，所以必须等它报到。 */
  async #waitForGate(gate: Gate): Promise<number> {
    const ready = await Promise.race([
      gate.ready,
      setTimeout(this.gateTimeout, undefined, { ref: false }),
    ]);
    if (ready === undefined) {
      throw new Error('没能装上权限检查，不能保证遵守项目规则，所以没有执行');
    }
    return ready;
  }

  /** 代理里的插件来问能不能用一个工具。 */
  async decide({ id, tool, args }: GateCall): Promise<boolean> {
    if (!this.#live || this.#over || this.options.signal.aborted) return false;
    const { team, options } = this;
    this.#judged.push({ id, tool });
    const names = options.tools.map(({ name }) => name);
    if (team && isTeamTool(tool, team.name, names)) return true;
    const requests = toRequests(describeTool(id, tool, args));
    if (!(await this.#authorize(requests)) || options.signal.aborted) return false;
    if (this.runtime.id === 'hermes') {
      // 它自己的规则可能对同一件事再问一次。
      for (const request of requests) {
        if (isSpecific(request)) this.#cleared.push({ callId: id, key: this.#key(request) });
      }
    }
    return true;
  }

  /** 用户可能把代理设成了自动放行，每次都改回逐项询问。改不了就不执行。 */
  async #askForEverything(connection: AcpConnection, opened: Json): Promise<void> {
    const sessionId = this.#sessionId;
    const modes = asObject(opened.modes);
    if (Array.isArray(modes.availableModes)) {
      if (modes.currentModeId === ASK_MODE) return;
      if (modes.availableModes.some((mode) => asObject(mode).id === ASK_MODE)) {
        await connection.request('session/set_mode', { sessionId, modeId: ASK_MODE });
        return;
      }
    }
    const options = Array.isArray(opened.configOptions) ? opened.configOptions.map(asObject) : [];
    const mode = options.find((option) => option.category === 'mode' || option.id === 'mode');
    if (mode?.currentValue === ASK_MODE) return;
    if (mode && JSON.stringify(mode.options ?? null).includes(`"value":"${ASK_MODE}"`)) {
      await connection.request('session/set_config_option', {
        sessionId,
        configId: mode.id,
        value: ASK_MODE,
      });
      return;
    }
    if (this.gate) return;
    throw new Error('没有提供逐项询问的模式，不能保证遵守项目规则，所以没有执行');
  }

  #prompt(): Json[] {
    const { prompt, images, instructions } = this.options;
    const session = asObject(this.#capabilities.sessionCapabilities);
    // 不支持单独传说明的，每轮都放在消息前面，中途改职责或规则才能生效。
    const text = session.systemPrompt
      ? prompt.startsWith('/')
        ? `用户说：${prompt}`
        : prompt
      : `以下是你的工作说明，每轮以最新的为准：\n\n${instructions}\n\n${HOUSE_RULES}\n\n---\n\n${prompt}`;
    return [
      ...images.map(({ mediaType, data }) => ({ type: 'image', mimeType: mediaType, data })),
      { type: 'text', text },
    ];
  }

  #flushText(): void {
    const text = this.#text.trim();
    this.#text = '';
    if (text) this.#emit({ type: 'text', text });
  }

  #onUpdate(update: Json): void {
    if (!this.#live) return;
    switch (update.sessionUpdate) {
      case 'agent_thought_chunk': {
        const { type, text } = asObject(update.content);
        if (type !== 'text' || !text) break;
        this.#flushText();
        this.#thinking = true;
        this.#emit({ type: 'thinking', text: String(text) });
        break;
      }
      case 'agent_message_chunk': {
        const content = asObject(update.content);
        if (this.#thinking) this.#emit({ type: 'thinking-end' });
        this.#thinking = false;
        if (update.messageId != null && update.messageId !== this.#messageId) this.#flushText();
        this.#messageId = update.messageId ?? this.#messageId;
        if (content.type !== 'text') break;
        this.#text += String(content.text ?? '');
        if (this.#text.trim()) this.#emit({ type: 'writing', text: this.#text.trimStart() });
        break;
      }
      case 'tool_call':
      case 'tool_call_update':
        if (typeof update.toolCallId === 'string') this.#onToolCall(update as ToolCall);
        break;
      case 'current_mode_update':
        if (update.currentModeId !== ASK_MODE && update.currentModeId !== 'plan') {
          this.#stop(new Error('自己换成了自动放行的模式，已停下'));
        }
        break;
    }
  }

  #isTeam(call: ToolCall): boolean {
    const names = this.options.tools.map((tool) => tool.name);
    return !!this.team && isTeamCall(call, this.team.name, names);
  }

  #remember(update: ToolCall): ToolCall {
    let call = mergeCall(this.#calls.get(update.toolCallId), update);
    if (this.gate && typeof update.title === 'string' && update.rawInput) {
      call = { ...call, ...describeTool(call.toolCallId, update.title, asObject(update.rawInput)) };
    }
    this.#calls.set(call.toolCallId, call);
    return call;
  }

  #onToolCall(update: ToolCall): void {
    if (this.#repeated.has(update.toolCallId)) return;
    const call = this.#remember(update);
    this.#flushText();
    // 协作工具由会话层显示成 Bot 之间的消息。
    if (this.#isTeam(call)) return;
    const { toolCallId: callId, status } = call;
    const ended = status === 'completed' || status === 'failed';
    // 有的代理在参数还没传完时就说执行中，等有了参数再显示。
    if (ended || (status === 'in_progress' && call.rawInput != null)) {
      this.#announce(call);
    }
    if (!ended) return;
    this.#emit({ type: 'tool-end', callId, ok: status === 'completed' });
    // 同意只对这一次有效，没用上的收回。
    for (let index = this.#cleared.length - 1; index >= 0; index -= 1) {
      if (this.#cleared[index]?.callId === callId) this.#cleared.splice(index, 1);
    }
    // Hermes 在两边用的 id 不同，只能按工具名对。标题以工具名开头，后面可能跟着参数。
    const [name] = String(call.firstTitle ?? call.title).split(':');
    const judged = this.#judged.findIndex(
      ({ id, tool }) => id === callId || (this.runtime.id === 'hermes' && tool === name),
    );
    if (judged >= 0) {
      this.#judged.splice(judged, 1);
      this.#settled.add(callId);
    }
    if (status === 'completed' && !this.#settled.has(callId)) {
      this.#settled.add(callId);
      this.#checks.push(this.#reviewUnasked(call));
    }
  }

  #announce(call: ToolCall): void {
    if (this.#announced.has(call.toolCallId)) return;
    this.#announced.add(call.toolCallId);
    this.#emit({ type: 'tool-start', callId: call.toolCallId, summary: summaryOf(call) });
  }

  /** 代理没有问就做完的操作。规则本来就允许的记下来，不允许的立刻停下。 */
  async #reviewUnasked(call: ToolCall): Promise<void> {
    for (const request of toRequests(call)) {
      if (this.#performed.has(this.#key(request))) continue;
      if (await this.options.report(request)) continue;
      this.#stop(new Error(`没有先问就执行了“${request.summary}”，不符合项目规则，已停下`));
      return;
    }
  }

  #key({ kind, command, path }: ToolRequest): string {
    if (kind === 'command') return `command:${command}`;
    return `${kind === 'read' ? 'read' : 'change'}:${path ? resolve(this.options.cwd, path) : ''}`;
  }

  /** 每一项都允许才算允许。 */
  async #authorize(requests: ToolRequest[]): Promise<boolean> {
    let asking: ToolRequest | undefined;
    for (const request of requests) {
      const verdict = await this.options.check(request);
      if (verdict === 'deny') return false;
      if (verdict === 'ask') {
        asking = asking ? { ...asking, summary: `${asking.summary}\n${request.summary}` } : request;
      }
    }
    return asking ? this.options.ask(asking) : true;
  }

  /** 我们代为执行之前的判断。刚刚已经同意过的不再问第二次。 */
  async #guard(request: ToolRequest): Promise<void> {
    const key = this.#key(request);
    const index = this.#cleared.findIndex((item) => item.key === key);
    if (index >= 0) this.#cleared.splice(index, 1);
    else if (!(await this.#authorize([request]))) {
      throw new RpcError(-32603, '用户或项目规则不允许这个操作');
    }
    if (this.options.signal.aborted) throw new RpcError(-32603, '已停下');
    this.#performed.add(key);
  }

  async #onRequest(method: string, params: Json): Promise<unknown> {
    // 准备会话时只需要读文件。其他操作等我们发出消息之后才接受，这一轮结束后都不接受。
    if (this.#over || (!this.#live && method !== 'fs/read_text_file')) {
      throw new RpcError(-32600, '现在不能执行');
    }
    switch (method) {
      case 'session/request_permission':
        return { outcome: await this.#onPermission(params) };
      case 'fs/read_text_file':
        return this.#readFile(params);
      case 'fs/write_text_file': {
        const path = this.#pathIn(params);
        const callId = `write:${path}`;
        await this.#guard({ callId, kind: 'write', summary: `写入 ${path}`, path });
        await writeFile(path, String(params.content ?? ''));
        return {};
      }
      case 'terminal/create': {
        const command = commandLine(params);
        const { cwd } = this.options;
        const folder = typeof params.cwd === 'string' ? resolve(cwd, params.cwd) : cwd;
        const callId = `command:${command.text}`;
        await this.#guard({
          callId,
          kind: 'command',
          summary: folder === resolve(cwd) ? command.text : `${command.text}（在 ${folder}）`,
          command: command.text,
        });
        return { terminalId: this.#terminals.create(command, params, folder) };
      }
      default:
        if (method.startsWith('terminal/')) return this.#terminals.handle(method, params);
        throw new RpcError(-32601, 'Method not found');
    }
  }

  #pathIn(params: Json): string {
    if (typeof params.path !== 'string' || !params.path) throw new RpcError(-32602, '缺少路径');
    return resolve(this.options.cwd, params.path);
  }

  async #readFile(params: Json): Promise<Json> {
    const path = this.#pathIn(params);
    // 同一个文件在一轮里会读很多次，判断过一次就够。
    const request: ToolRequest = {
      callId: `read:${path}`,
      kind: 'read',
      summary: `读取 ${path}`,
      path,
    };
    if (!this.#performed.has(this.#key(request))) await this.#guard(request);
    let content: string;
    try {
      content = await readFile(path, 'utf8');
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      throw new RpcError(missing ? -32002 : -32603, missing ? '文件不存在' : '读不了这个文件');
    }
    const { line, limit } = params;
    if (typeof line !== 'number' && typeof limit !== 'number') return { content };
    const start = Math.max(0, (typeof line === 'number' ? line : 1) - 1);
    const lines = content.split(/(?<=\n)/);
    return {
      content: lines.slice(start, typeof limit === 'number' ? start + limit : undefined).join(''),
    };
  }

  /** 每一项都是插件刚问过的才算数，用一次就作废。 */
  #consume(requests: ToolRequest[]): boolean {
    if (!requests.every(isSpecific)) return false;
    const found = requests.map((request) =>
      this.#cleared.findIndex((item) => item.key === this.#key(request)),
    );
    if (found.length === 0 || found.includes(-1)) return false;
    for (const index of [...new Set(found)].sort((a, b) => b - a)) this.#cleared.splice(index, 1);
    return true;
  }

  async #onPermission(params: Json): Promise<Json> {
    const { toolCallId } = asObject(params.toolCall);
    if (typeof toolCallId !== 'string') throw new RpcError(-32602, '缺少 toolCallId');
    const call = this.#remember(params.toolCall as ToolCall);
    const options = Array.isArray(params.options) ? params.options.map(asObject) : [];
    // 只选“允许一次”。长期放行会让代理以后不再来问。
    const once = options.filter((option) => option.kind === 'allow_once');
    const reject = options.find((option) => option.kind === 'reject_once');
    const refuse = () =>
      reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' };
    this.#settled.add(toolCallId);
    // 有几个“允许”选项的是在提问或让用户选方案，这里还不能回答。
    if (once.length !== 1) return refuse();
    const allow = { outcome: 'selected', optionId: once[0]?.optionId };
    if (this.#isTeam(call)) return allow;

    const requests = toRequests(call);
    if (this.gate && this.#consume(requests)) {
      this.#repeated.add(toolCallId);
      return allow;
    }
    this.#flushText();
    this.#announce(call);
    // 让界面先显示这一步，再标记它的结果。
    await setImmediate();
    if (!(await this.#authorize(requests))) {
      return this.options.signal.aborted ? { outcome: 'cancelled' } : refuse();
    }
    for (const request of requests) {
      this.#cleared.push({ callId: toolCallId, key: this.#key(request) });
      // 修改文件之前总要先读它。
      if (request.path) this.#performed.add(`read:${resolve(this.options.cwd, request.path)}`);
    }
    return allow;
  }
}

/** 说得清是哪条命令或哪个文件，才能判断两次问的是不是同一件事。 */
const isSpecific = ({ command, path }: ToolRequest): boolean => !!(command || path);

const summaryOf = (call: ToolCall): string =>
  toRequests(call)
    .map((request) => request.summary)
    .join('\n');

/** `data` 是应用数据目录里给代理用的文件夹。 */
export function acpDriver(
  data: string,
  start: typeof prepare = prepare,
  gateTimeout?: number,
): AgentDriver {
  return {
    transport: 'acp',
    async *runTurn(options) {
      const runtime = RUNTIMES.find((candidate) => candidate.id === options.runtimeId);
      if (!runtime) throw new Error('找不到这个代理');
      const { model, gateway } = options;
      let turn: Turn | undefined;
      const gate = GATED.has(runtime.id)
        ? await startGate(async (call) => (await turn?.decide(call)) ?? false)
        : undefined;
      let team: TeamServer | undefined;
      try {
        const command = await start(runtime, data, {
          ...(model ? { model } : {}),
          ...(gateway ? { gateway } : {}),
          ...(gate ? { gate } : {}),
          botId: options.botId,
        });
        // Hermes 按名字记住会话里的工具，换了名字或不再提供，下一轮就会出错。
        // 所以它每轮都用同一个名字，没有工具也连上。它的目录里没有别的 MCP 服务器。
        const id = runtime.id === 'hermes' ? shortId(options.botId) : undefined;
        team =
          id || options.tools.length > 0 ? await startTeamServer(options.tools, id) : undefined;
        turn = new Turn(
          runtime,
          command,
          options,
          team,
          gate,
          gateTimeout ?? (command.background ? WORKER_TIMEOUT_MS : GATE_TIMEOUT_MS),
        );
        yield* turn.run();
      } finally {
        gate?.close();
        team?.close();
      }
    },
  };
}
