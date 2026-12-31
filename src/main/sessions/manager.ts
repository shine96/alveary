import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { type Access, accessOf } from '@shared/access';
import { canRun, RUNTIMES, type RuntimeTransport } from '@shared/agents';
import type { Bee, Hive } from '@shared/hive';
import type { HivesSnapshot } from '@shared/ipc';
import { parseModelRef } from '@shared/providers';
import { RULES } from '@shared/rules';
import type { PromptInput, Session, SessionItem } from '@shared/session';
import { type AgentDriver, SessionLost, type TeamTool, type ToolRequest } from '../agents/driver';
import type { AuditLog } from '../hives/audit-log';
import type { HiveStore } from '../hives/store';
import type { ModelGateway, OpenRoute } from '../providers/gateway';
import type { ConversationStore } from './conversations';
import { judge, type Ruling } from './policy';
import { promptInput } from './prompt-input';
import { recap } from './recap';
import { withSkill } from './skills';
import { orchestrate, swarm, type TeamWork } from './team';

/** 一次“发送”引起的全部工作，可能有多个 Bot 参与。 */
interface Run {
  abort: AbortController;
  beeIds: Set<string>;
  folder: string;
  input: PromptInput;
}

interface Thread extends Session {
  /** 每个 Bot 在这个对话里各有一段自己的上下文。 */
  resume: Map<string, string>;
  run?: Run;
}

interface TurnContext {
  thread: Thread;
  run: Run;
  beeId: string;
  /** 这个 Bot 此刻在做的事，等用户确认完之后恢复显示。 */
  activity: string;
}

type NewItem = SessionItem extends infer Item
  ? Item extends SessionItem
    ? Omit<Item, 'id'>
    : never
  : never;

const RULE_NAME: Record<Exclude<Ruling['rule'], keyof typeof RULES>, string> = {
  'outside-project': '项目文件夹之外的文件',
  'unknown-tool': '没有对应规则的工具',
  internal: '内部操作',
  'read-only': '这段对话是只读的',
};

/** 每次变化都会把整段对话发给界面，不能无限变长。 */
const MAX_ITEMS = 1000;
/** 一段思考最多留这么多字。 */
const MAX_THINKING = 50_000;
/** 思考和回答一次只来几个字，攒一下再发给界面。界面会逐字补上。 */
const STREAM_DELAY_MS = 120;

/** 同一个 Bot 可以在几个项目里，各有各的单独对话。 */
const threadKey = ({ hiveId, threadId }: Pick<Session, 'hiveId' | 'threadId'>) =>
  `${hiveId}/${threadId}`;

const allowedBy = (hive: Hive, thread: Session) =>
  accessOf(hive, thread.threadId) === 'full' ? '完全访问，没有询问' : '规则允许';

function ruleName(rule: Ruling['rule']): string {
  return rule in RULES
    ? RULES[rule as keyof typeof RULES].label
    : RULE_NAME[rule as keyof typeof RULE_NAME];
}

function instructionsFor(hive: Hive, bee: Bee, access: Access, brief: string): string {
  const memories = hive.memories.filter(
    (memory) => memory.enabled && (memory.scope === 'hive' || memory.scope === bee.id),
  );
  return [
    // 直接和 Bot 对话时没有项目，见 `HiveStore`。
    hive.id === bee.id
      ? `你是“${bee.name}”，用户的 Bot。用户正在直接和你对话，当前文件夹是你自己的工作文件夹。`
      : `你是“${bee.name}”，“${hive.name}”项目里的一个 Bot。`,
    hive.goal && `项目目标：${hive.goal}`,
    bee.instructions && `你的角色定义（SOUL.md）：\n${bee.instructions}`,
    memories.length > 0 &&
      `团队记忆：\n${memories.map((memory) => `- ${memory.title}${memory.body ? `：${memory.body}` : ''}`).join('\n')}`,
    access === 'read' &&
      '用户把这段对话设为只读：你只能查看文件，不能修改文件或运行命令。需要改动时，说明要改什么。',
    brief,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** 不是每个代理都能用任意模型。能用时返回 `null`。 */
function modelProblem(bee: Bee, model: string): string | null {
  const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);
  if (runtime?.needsModel && !model) {
    return `${bee.name} 用的 ${runtime.name} 需要指定模型，请在 Bot 详情里选一个`;
  }
  if (!model || runtime?.transport !== 'acp') return null;
  if (runtime.ownModelsOnly) {
    return `${bee.name} 用的 ${runtime.name} 只能用自己账号的默认模型，请把模型改回默认`;
  }
  if (parseModelRef(model)) return null;
  return `${bee.name} 用的 ${runtime.name} 不能用 Claude Code 账号的模型，请换一个模型`;
}

/** 项目、项目里的每个 Bot，以及不在项目里的 Bot 各有一个对话。所有工具调用都在这里按项目规则判断并记入审计。 */
export class SessionManager {
  /** 正在进行的思考是什么时候开始的。 */
  readonly #thinkingSince = new Map<string, number>();
  /** 每个 Bot 正在写的那段回答。 */
  readonly #writing = new Map<string, Extract<SessionItem, { kind: 'agent' }>>();
  readonly #updating = new Set<Thread>();
  readonly #picked = new Set<string>();
  #threads = new Map<string, Thread>();
  #approvals = new Map<string, (allow: boolean) => void>();

  constructor(
    private readonly hives: HiveStore,
    private readonly audit: AuditLog,
    private readonly drivers: Partial<Record<RuntimeTransport, AgentDriver>>,
    private readonly gateway: Pick<ModelGateway, 'open'>,
    private readonly conversations: Pick<ConversationStore, 'load' | 'save' | 'remove'>,
    private readonly notify: {
      session(session: Session): void;
      hives(snapshot: HivesSnapshot): void;
    },
    /** 应用数据目录，Bot 改动它之前一定要先问。 */
    private readonly appData?: string,
  ) {}

  /** 每次都读最新的规则和权限，用户中途收紧立刻生效。 */
  #judge(hive: Hive, thread: Thread, run: Run, request: ToolRequest): Ruling {
    return judge(request, hive.rules, run.folder, {
      attached: run.input.files,
      access: accessOf(hive, thread.threadId),
      appData: this.appData,
    });
  }

  /** 记下用户在系统对话框里选过的文件，只有它们能附在消息里。 */
  allowFiles(paths: string[]): void {
    for (const path of paths) this.#picked.add(path);
  }

  /** 读出上次保存的对话。 */
  restore(): void {
    for (const conversation of this.conversations.load()) {
      // 项目或 Bot 找不到时先不读，也不删文件：可能只是项目数据损坏了。
      if (!this.#exists(conversation)) continue;
      this.#threads.set(threadKey(conversation), { ...conversation, running: false });
    }
  }

  /** 忘掉一段对话，代理下次从头开始。返回 `null` 表示已经清空，否则是原因。 */
  clear(hiveId: string, threadId: string): string | null {
    const thread = this.#threads.get(threadKey({ hiveId, threadId }));
    if (!thread) return null;
    if (thread.running) return '还在执行，先停下再清空';
    this.#forget(thread);
    this.notify.session({ hiveId, threadId, running: false, items: [] });
    return null;
  }

  list(hiveId: string): Session[] {
    return [...this.#threads.values()].filter((thread) => thread.hiveId === hiveId).map(toPublic);
  }

  /** 返回 `null` 表示已经开始，否则是没能开始的原因。 */
  async send(raw: unknown): Promise<string | null> {
    const parsed = promptInput.safeParse(raw);
    if (!parsed.success) return '内容太长，或者图片不符合要求（最多 6 张，每张不超过 5 MB）';
    const input = parsed.data as PromptInput;
    if (!input.text && !input.skillId && input.images.length + input.files.length === 0) {
      return '先写点内容再发送';
    }
    if (input.files.some((file) => !this.#picked.has(file))) return '请重新选择要附上的文件';

    let prompt = input.text;
    let skill: string | undefined;
    if (input.skillId) {
      const folder = this.#hive(input.hiveId)?.folder;
      const loaded = folder ? await withSkill(folder, input.skillId, input.text) : null;
      if (!loaded) return '找不到这个 skill，它可能已经被删除';
      prompt = loaded.prompt;
      skill = loaded.name;
    }
    if (input.files.length > 0) {
      const list = input.files.map((file) => `- ${file}`).join('\n');
      prompt = `${prompt || '请看附上的文件。'}\n\n用户附上了这些文件，需要时读取：\n${list}`;
    }
    await this.hives.syncSouls();
    await this.hives.openFolder(input.hiveId);
    // 从这里到开始执行之间不能有 await，否则两次发送可能同时通过检查。
    const hive = this.#hive(input.hiveId);
    if (!hive) return '找不到这个项目';
    if (!hive.folder) return '这个项目没有文件夹，请新建一个项目';
    if (hive.paused) return '项目已暂停，先点“继续”';
    const forTeam = input.threadId === hive.id;
    const bees = forTeam ? hive.bees : hive.bees.filter((bee) => bee.id === input.threadId);
    if (bees.length === 0) return forTeam ? '先给项目添加一个 Bot' : '找不到这个 Bot';
    const problem = this.#problemWith(bees, input.model);
    if (problem) return problem;

    const key = threadKey(input);
    let thread = this.#threads.get(key);
    if (!thread) {
      thread = {
        hiveId: hive.id,
        threadId: input.threadId,
        running: false,
        items: [],
        resume: new Map(),
      };
      this.#threads.set(key, thread);
    }
    const run: Run = {
      abort: new AbortController(),
      beeIds: new Set(bees.map((bee) => bee.id)),
      folder: hive.folder,
      input,
    };
    if (thread.items.length > MAX_ITEMS) thread.items = thread.items.slice(-MAX_ITEMS);
    thread.run = run;
    thread.running = true;
    this.#push(thread, {
      kind: 'user',
      text: input.text,
      ...(skill ? { skill } : {}),
      thumbnails: input.images.map((image) => image.thumbnail),
      ...(input.files.length > 0 ? { files: input.files.map((file) => basename(file)) } : {}),
    });
    void this.#start(thread, run, hive, prompt || '请看图片。');
    return null;
  }

  answer(approvalId: string, allow: boolean): void {
    this.#approvals.get(approvalId)?.(allow);
  }

  stop(threadId: string): void {
    // 一个 Bot 同一时间只在一个项目里执行，所以不会停错。
    for (const thread of this.#threads.values()) {
      if (thread.threadId === threadId) thread.run?.abort.abort();
    }
  }

  /** 项目数据变化后，停掉已暂停的项目和用到已删除 Bot 的工作。 */
  reconcile(): void {
    for (const thread of this.#threads.values()) {
      const hive = this.#hive(thread.hiveId);
      const beeIds = new Set(hive?.bees.map((bee) => bee.id));
      const lostBee = [...(thread.run?.beeIds ?? [])].some((id) => !beeIds.has(id));
      if (!hive || hive.paused || lostBee) thread.run?.abort.abort();
      // 只是移出项目的话留着，重新加入后还能接着说。
      if (!this.#exists(thread)) this.#forget(thread);
    }
  }

  stopAll(): void {
    for (const thread of this.#threads.values()) thread.run?.abort.abort();
  }

  /** 对话所属的项目和 Bot 都还在。 */
  #exists({ hiveId, threadId }: Pick<Session, 'hiveId' | 'threadId'>): boolean {
    return !!this.#hive(hiveId) && !!this.hives.find(threadId);
  }

  #forget(thread: Thread): void {
    this.#threads.delete(threadKey(thread));
    this.conversations.remove(thread);
  }

  #hive(hiveId: string): Hive | undefined {
    return this.hives.find(hiveId);
  }

  #bee(hiveId: string, beeId: string): Bee | undefined {
    return this.#hive(hiveId)?.bees.find((candidate) => candidate.id === beeId);
  }

  #driverOf(bee: Bee): AgentDriver | undefined {
    const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);
    return runtime && canRun(runtime) ? this.drivers[runtime.transport] : undefined;
  }

  #problemWith(bees: Bee[], chosen: string | undefined): string | null {
    for (const bee of bees) {
      if (!this.#driverOf(bee)) {
        const name = RUNTIMES.find((runtime) => runtime.id === bee.runtimeId)?.name;
        return `${bee.name} 用的 ${name ?? '代理'} 还没有接入，请先换成别的代理`;
      }
      const mismatch = modelProblem(bee, chosen ?? bee.model);
      if (mismatch) return mismatch;
      const busy = [...this.#threads.values()].some((thread) => thread.run?.beeIds.has(bee.id));
      if (busy) return `${bee.name} 还在执行上一件事，等它完成或先停下`;
    }
    return null;
  }

  async #start(thread: Thread, run: Run, hive: Hive, prompt: string): Promise<void> {
    const { signal } = run.abort;
    const startedWith = run.input.images;
    // 图片只在每个 Bot 的第一轮发送，之后已经在它的上下文里。
    const seen = new Set<string>();
    const turn: TeamWork['turn'] = (bee, text, options) => {
      const images = text === prompt && !seen.has(bee.id) ? startedWith : [];
      seen.add(bee.id);
      return this.#turn(thread, run, bee, text, { ...options, images });
    };
    try {
      if (thread.threadId === hive.id) {
        const record: TeamWork['record'] = (event) => {
          this.#push(thread, { kind: 'team', ...event });
          void this.hives
            .recordMessage(hive.id, {
              from: event.beeId,
              to: event.to,
              kind: event.act === 'assign' ? 'handoff' : 'note',
              text: event.act === 'claim' ? `认领：${event.text}` : event.text,
            })
            .then(() => this.notify.hives(this.hives.snapshot));
        };
        const work = { hive, prompt, turn, record, signal };
        await (hive.mode === 'hive' ? swarm(work) : orchestrate(work));
      } else {
        const [bee] = hive.bees.filter((candidate) => candidate.id === thread.threadId);
        if (bee) await turn(bee, prompt, { brief: '', tools: [] });
      }
    } catch {
      // 原因已经在 #turn 里写进对话。
    }
    thread.running = false;
    delete thread.run;
    this.#changed(thread);
  }

  /** 一个 Bot 执行一轮，返回它最后说的话。 */
  async #turn(
    thread: Thread,
    run: Run,
    bee: Bee,
    prompt: string,
    options: { brief: string; tools: TeamTool[]; images: PromptInput['images'] },
  ): Promise<string> {
    const { signal } = run.abort;
    signal.throwIfAborted();
    // 每轮都读最新的数据，用户中途改了职责或记忆能用上。
    const hive = this.#hive(thread.hiveId);
    const current = this.#bee(thread.hiveId, bee.id);
    const driver = current && this.#driverOf(current);
    if (!hive || !current || !driver) throw new Error('这个 Bot 已经不能用了');

    const context: TurnContext = {
      thread,
      run,
      beeId: bee.id,
      activity: prompt.replace(/\s+/g, ' ').slice(0, 200),
    };
    this.#setStatus(context, 'running', context.activity);
    const model = run.input.model ?? current.model;
    // 换了代理后，原来的会话 id 就不能用了。
    const resumeKey = `${current.runtimeId}/${bee.id}`;
    let resume = thread.resume.get(resumeKey);
    let last = '';
    let route: OpenRoute | null = null;
    try {
      route = await this.gateway.open(model, current.effort);
      const attempt = () =>
        driver.runTurn({
          runtimeId: current.runtimeId,
          botId: bee.id,
          prompt: resume ? prompt : recap(thread.items, bee.id) + prompt,
          images: options.images,
          cwd: run.folder,
          instructions: instructionsFor(
            hive,
            current,
            accessOf(hive, thread.threadId),
            options.brief,
          ),
          tools: options.tools,
          ...(route ? { model: route.model, gateway: route.gateway } : model ? { model } : {}),
          ...(current.effort ? { effort: current.effort } : {}),
          ...(resume ? { resume } : {}),
          signal,
          check: (request) => this.#check(context, request),
          ask: (request) => this.#ask(context, request),
          report: (request) => this.#report(context, request),
        });
      const work = async () => {
        for await (const event of attempt()) {
          switch (event.type) {
            case 'session':
              thread.resume.set(resumeKey, event.id);
              break;
            case 'writing':
              this.#endThinking(thread, bee.id);
              this.#write(thread, bee.id, event.text);
              break;
            case 'thinking':
              this.#dropWriting(thread, bee.id);
              this.#think(thread, bee.id, event.text);
              break;
            case 'thinking-end':
              this.#endThinking(thread, bee.id);
              break;
            case 'text':
              this.#endThinking(thread, bee.id);
              last = event.text;
              this.#write(thread, bee.id, event.text);
              this.#endWriting(bee.id);
              this.#changed(thread);
              break;
            case 'tool-start':
              this.#dropWriting(thread, bee.id);
              this.#endThinking(thread, bee.id);
              thread.items.push({
                id: event.callId,
                kind: 'tool',
                beeId: bee.id,
                summary: event.summary,
                state: 'running',
              });
              this.#changed(thread);
              break;
            case 'tool-end':
              this.#finishTool(thread, event.callId, event.ok ? 'done' : 'failed');
              break;
          }
        }
      };
      try {
        await work();
      } catch (error) {
        if (!(error instanceof SessionLost)) throw error;
        thread.resume.delete(resumeKey);
        resume = undefined;
        await work();
      }
      signal.throwIfAborted();
      this.#endTurn(context, 'idle', '已完成上一件事');
      return last;
    } catch (error) {
      if (signal.aborted) {
        this.#endTurn(context, 'idle', '已停下');
      } else {
        const text = (error instanceof Error ? error.message : String(error)) || '代理意外退出';
        this.#push(thread, { kind: 'error', beeId: bee.id, text });
        this.#endTurn(context, 'failed', '执行出错');
      }
      throw error;
    } finally {
      route?.close();
    }
  }

  async #check({ thread, run, beeId }: TurnContext, request: ToolRequest) {
    const hive = this.#hive(thread.hiveId);
    if (!hive || hive.paused || run.abort.signal.aborted) return 'deny';
    const { level, rule } = this.#judge(hive, thread, run, request);
    if (level === 'ask' || rule === 'internal') return level;
    await this.#record(
      thread,
      beeId,
      request,
      level === 'allow' ? allowedBy(hive, thread) : `规则禁止：${ruleName(rule)}`,
    );
    if (level === 'deny') this.#finishTool(thread, request.callId, 'denied');
    return level;
  }

  /** 代理没有问就做完的操作，如实记下来。 */
  async #report({ thread, run, beeId }: TurnContext, request: ToolRequest): Promise<boolean> {
    const hive = this.#hive(thread.hiveId);
    const allowed = !!hive && this.#judge(hive, thread, run, request).level === 'allow';
    const basis = allowed ? allowedBy(hive, thread) : '代理没有先问就执行了，已停下';
    await this.#record(thread, beeId, request, basis);
    return allowed;
  }

  async #ask(context: TurnContext, request: ToolRequest): Promise<boolean> {
    const { thread, run, beeId } = context;
    const hive = this.#hive(thread.hiveId);
    const { signal } = run.abort;
    if (!hive || signal.aborted) return false;
    const item: SessionItem = {
      id: randomUUID(),
      kind: 'approval',
      beeId,
      summary: request.summary,
      rule: ruleName(this.#judge(hive, thread, run, request).rule),
      state: 'pending',
    };
    thread.items.push(item);
    this.#setStatus(context, 'waiting', `想要：${request.summary}`);

    const stopped = () => this.answer(item.id, false);
    const allow = await new Promise<boolean>((resolve) => {
      this.#approvals.set(item.id, resolve);
      signal.addEventListener('abort', stopped, { once: true });
    });
    signal.removeEventListener('abort', stopped);
    this.#approvals.delete(item.id);

    await this.#record(
      thread,
      beeId,
      request,
      allow ? '你允许了一次' : signal.aborted ? '停下时未批准' : '你已拒绝',
    );
    item.state = allow ? 'allowed' : 'denied';
    if (!allow) this.#finishTool(thread, request.callId, 'denied');
    // 同一个 Bot 可能同时有几个操作在等。
    const next = thread.items.find(
      (other) => other.kind === 'approval' && other.beeId === beeId && other.state === 'pending',
    );
    if (next?.kind === 'approval') this.#setStatus(context, 'waiting', `想要：${next.summary}`);
    else this.#setStatus(context, 'running', context.activity);
    return allow;
  }

  #record(thread: Thread, beeId: string, request: ToolRequest, basis: string): Promise<void> {
    return this.audit.append({
      hiveId: thread.hiveId,
      at: new Date().toISOString(),
      actor: this.#bee(thread.hiveId, beeId)?.name ?? '已移除的 Bot',
      action: request.summary,
      basis,
    });
  }

  #push(thread: Thread, item: NewItem): void {
    thread.items.push({ id: randomUUID(), ...item });
    this.#changed(thread);
  }

  #think(thread: Thread, beeId: string, text: string): void {
    // 紧接着的两段思考合成一段显示。团队里别的 Bot 可能在中间插话，所以按 Bot 找。
    let item = thread.items.findLast((one) => one.kind === 'user' || one.beeId === beeId);
    if (item?.kind !== 'thinking') {
      // 有的模型只给空的思考内容，不显示。
      if (!text.trim()) return;
      item = {
        id: randomUUID(),
        kind: 'thinking',
        beeId,
        text: '',
        state: 'running',
        seconds: 0,
      };
      thread.items.push(item);
    }
    if (item.kind !== 'thinking') return;
    if (item.state === 'done' && !text.trim()) {
      item.text += text;
      return;
    }
    if (!this.#thinkingSince.has(item.id)) this.#thinkingSince.set(item.id, Date.now());
    item.state = 'running';
    if (item.text.length < MAX_THINKING) item.text += item.text ? text : text.trimStart();
    this.#changedSoon(thread);
  }

  /** 更新正在写的回答，没有就新加一段。一个 Bot 同一时间只在一个对话里执行，所以按 Bot 记。 */
  #write(thread: Thread, beeId: string, text: string): void {
    let item = this.#writing.get(beeId);
    if (!item) {
      item = { id: randomUUID(), kind: 'agent', beeId, text: '', writing: true };
      this.#writing.set(beeId, item);
      thread.items.push(item);
    }
    item.text = text;
    this.#changedSoon(thread);
  }

  #endWriting(beeId: string): void {
    const item = this.#writing.get(beeId);
    if (item) item.writing = false;
    this.#writing.delete(beeId);
  }

  /** 没写完就去做别的，说明连接断过，代理会从头再来，留着会重复。 */
  #dropWriting(thread: Thread, beeId: string): void {
    const item = this.#writing.get(beeId);
    if (!item) return;
    this.#writing.delete(beeId);
    thread.items = thread.items.filter((one) => one !== item);
  }

  #changedSoon(thread: Thread): void {
    if (this.#updating.has(thread)) return;
    this.#updating.add(thread);
    setTimeout(() => {
      this.#updating.delete(thread);
      this.#changed(thread);
    }, STREAM_DELAY_MS);
  }

  #endThinking(thread: Thread, beeId: string): void {
    for (const item of thread.items) {
      if (item.kind !== 'thinking' || item.beeId !== beeId || item.state === 'done') continue;
      const since = this.#thinkingSince.get(item.id) ?? Date.now();
      this.#thinkingSince.delete(item.id);
      item.state = 'done';
      item.seconds = Math.max(1, item.seconds + Math.round((Date.now() - since) / 1000));
      this.#changed(thread);
    }
  }

  #finishTool(thread: Thread, callId: string, state: 'done' | 'failed' | 'denied'): void {
    // 每轮都是新的代理进程，编号可能和之前的重复，只看最近的一个。
    const item = thread.items.findLast((candidate) => candidate.id === callId);
    // 已经标成“被拒绝”的，不再改成失败。
    if (item?.kind === 'tool' && item.state === 'running') item.state = state;
    this.#changed(thread);
  }

  #endTurn(context: TurnContext, status: 'idle' | 'failed', activity: string): void {
    this.#endThinking(context.thread, context.beeId);
    // 中途停下时，写了一半的也留着。
    this.#endWriting(context.beeId);
    for (const item of context.thread.items) {
      if (item.kind === 'tool' && item.beeId === context.beeId && item.state === 'running') {
        item.state = 'failed';
      }
    }
    this.#setStatus(context, status, activity);
  }

  #setStatus({ thread, beeId }: TurnContext, status: Bee['status'], activity: string): void {
    this.hives.setBeeStatus(thread.hiveId, beeId, { status, activity });
    this.#changed(thread);
    this.notify.hives(this.hives.snapshot);
  }

  #changed(thread: Thread): void {
    // 已经删除的对话可能还在收尾，不能又存回去。
    if (this.#threads.get(threadKey(thread)) !== thread) return;
    this.conversations.save(thread);
    this.notify.session(toPublic(thread));
  }
}

function toPublic({ hiveId, threadId, running, items }: Thread): Session {
  return { hiveId, threadId, running, items: items.map((item) => ({ ...item })) };
}
