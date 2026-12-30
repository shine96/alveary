import { randomUUID } from 'node:crypto';
import { RUNTIMES, type RuntimeTransport } from '@shared/agents';
import type { Bee, Hive } from '@shared/hive';
import { MAGPIE_URL } from '@shared/magpie';
import { RULES } from '@shared/rules';
import type { Session, SessionItem } from '@shared/session';
import type { AgentDriver, ToolRequest } from '../agents/driver';
import type { AuditLog } from '../hives/audit-log';
import type { HiveStore } from '../hives/store';
import { judge, type Ruling } from './policy';

interface LiveSession extends Session {
  resume?: string;
  abort?: AbortController;
}

const RULE_NAME: Record<Exclude<Ruling['rule'], keyof typeof RULES>, string> = {
  'outside-project': '项目文件夹之外的文件',
  'unknown-tool': '没有对应规则的工具',
  internal: '内部操作',
};

function ruleName(rule: Ruling['rule']): string {
  return rule in RULES
    ? RULES[rule as keyof typeof RULES].label
    : RULE_NAME[rule as keyof typeof RULE_NAME];
}

function instructionsFor(hive: Hive, bee: Bee): string {
  const memories = hive.memories.filter(
    (memory) => memory.enabled && (memory.scope === 'hive' || memory.scope === bee.id),
  );
  return [
    `你是“${bee.name}”，在“${hive.name}”项目里负责${bee.role}。`,
    hive.goal && `项目目标：${hive.goal}`,
    bee.instructions && `你的职责：${bee.instructions}`,
    memories.length > 0 &&
      `团队记忆：\n${memories.map((memory) => `- ${memory.title}${memory.body ? `：${memory.body}` : ''}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** 每个 Bot 一个会话。所有工具调用都在这里按蜂巢规则判断并记入审计。 */
export class SessionManager {
  #sessions = new Map<string, LiveSession>();
  #approvals = new Map<string, (allow: boolean) => void>();

  constructor(
    private readonly hives: HiveStore,
    private readonly audit: AuditLog,
    private readonly drivers: Partial<Record<RuntimeTransport, AgentDriver>>,
    private readonly notify: {
      session(session: Session): void;
      hives(hives: Hive[]): void;
    },
  ) {}

  list(hiveId: string): Session[] {
    return [...this.#sessions.values()]
      .filter((session) => session.hiveId === hiveId)
      .map(toPublic);
  }

  /** 返回 `null` 表示已经开始，否则是没能开始的原因。 */
  send(hiveId: string, beeId: string, input: string): string | null {
    const prompt = input.trim();
    const { hive, bee } = this.#find(hiveId, beeId);
    if (!hive || !bee) return '找不到这个 Bot';
    if (!prompt) return '先写点内容再发送';
    if (hive.sample || !hive.folder) return '示例蜂巢不能执行工作，请新建一个蜂巢';
    if (hive.paused) return '蜂巢已暂停，先点“继续”';
    const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);
    const driver = runtime?.ready ? this.drivers[runtime.transport] : undefined;
    if (!driver) return `${runtime?.name ?? '这个代理'} 还没有接入，请先换成 Claude Code`;

    let session = this.#sessions.get(beeId);
    if (session?.running) return '它还在执行上一件事';
    if (!session) {
      session = { hiveId, beeId, running: false, items: [] };
      this.#sessions.set(beeId, session);
    }
    session.items.push({ id: randomUUID(), kind: 'user', text: prompt });
    void this.#run(session, driver, hive, bee, hive.folder, prompt);
    return null;
  }

  answer(approvalId: string, allow: boolean): void {
    this.#approvals.get(approvalId)?.(allow);
  }

  stop(beeId: string): void {
    this.#sessions.get(beeId)?.abort?.abort();
  }

  /** 蜂巢数据变化后，停掉已暂停、已删除的那些会话。 */
  reconcile(): void {
    for (const session of this.#sessions.values()) {
      const { hive, bee } = this.#find(session.hiveId, session.beeId);
      if (!bee || hive?.paused) session.abort?.abort();
      if (!bee) this.#sessions.delete(session.beeId);
    }
  }

  stopAll(): void {
    for (const session of this.#sessions.values()) session.abort?.abort();
  }

  #find(hiveId: string, beeId: string) {
    const hive = this.hives.snapshot.hives.find((candidate) => candidate.id === hiveId);
    return { hive, bee: hive?.bees.find((candidate) => candidate.id === beeId) };
  }

  async #run(
    session: LiveSession,
    driver: AgentDriver,
    hive: Hive,
    bee: Bee,
    folder: string,
    prompt: string,
  ): Promise<void> {
    const abort = new AbortController();
    session.abort = abort;
    session.running = true;
    this.#setStatus(session, 'running', prompt);

    try {
      const events = driver.runTurn({
        prompt,
        cwd: folder,
        instructions: instructionsFor(hive, bee),
        ...(bee.model ? { model: bee.model } : {}),
        // magpie 的模型 ID 都带斜杠，代理自己的不带。
        ...(bee.model.includes('/') ? { gatewayUrl: MAGPIE_URL } : {}),
        ...(session.resume ? { resume: session.resume } : {}),
        signal: abort.signal,
        check: (request) => this.#check(session, request, folder),
        ask: (request) => this.#ask(session, request, folder, prompt),
      });
      for await (const event of events) {
        switch (event.type) {
          case 'session':
            session.resume = event.id;
            break;
          case 'text':
            this.#push(session, { id: randomUUID(), kind: 'agent', text: event.text });
            break;
          case 'tool-start':
            this.#push(session, {
              id: event.callId,
              kind: 'tool',
              summary: event.summary,
              state: 'running',
            });
            break;
          case 'tool-end':
            this.#finishTool(session, event.callId, event.ok ? 'done' : 'failed');
            break;
        }
      }
      this.#end(session, 'idle', '已完成上一件事');
    } catch (error) {
      if (abort.signal.aborted) {
        this.#end(session, 'idle', '已停下');
      } else {
        const text = error instanceof Error ? error.message : String(error);
        this.#push(session, { id: randomUUID(), kind: 'error', text: text || '代理意外退出' });
        this.#end(session, 'failed', '执行出错');
      }
    }
  }

  async #check(session: LiveSession, request: ToolRequest, folder: string) {
    const { hive, bee } = this.#find(session.hiveId, session.beeId);
    // 每次都读最新的规则，用户中途收紧立刻生效。
    if (!hive || !bee || hive.paused || session.abort?.signal.aborted) return 'deny';
    const { level, rule } = judge(request, hive.rules, folder);
    if (level === 'ask' || rule === 'internal') return level;
    await this.#record(
      session,
      request,
      level === 'allow' ? '规则允许' : `规则禁止：${ruleName(rule)}`,
    );
    if (level === 'deny') this.#finishTool(session, request.callId, 'denied');
    return level;
  }

  async #ask(session: LiveSession, request: ToolRequest, folder: string, activity: string) {
    const { hive } = this.#find(session.hiveId, session.beeId);
    const signal = session.abort?.signal;
    if (!hive || !signal || signal.aborted) return false;
    const item: SessionItem = {
      id: randomUUID(),
      kind: 'approval',
      summary: request.summary,
      rule: ruleName(judge(request, hive.rules, folder).rule),
      state: 'pending',
    };
    this.#push(session, item);
    this.#setStatus(session, 'waiting', `想要：${request.summary}`);

    const stopped = () => this.answer(item.id, false);
    const allow = await new Promise<boolean>((resolve) => {
      this.#approvals.set(item.id, resolve);
      signal.addEventListener('abort', stopped, { once: true });
    });
    signal.removeEventListener('abort', stopped);
    this.#approvals.delete(item.id);

    await this.#record(
      session,
      request,
      allow ? '你允许了一次' : signal.aborted ? '停下时未批准' : '你已拒绝',
    );
    item.state = allow ? 'allowed' : 'denied';
    if (!allow) this.#finishTool(session, request.callId, 'denied');
    this.#setStatus(session, 'running', activity);
    return allow;
  }

  #record(session: LiveSession, request: ToolRequest, basis: string): Promise<void> {
    const { bee } = this.#find(session.hiveId, session.beeId);
    return this.audit.append({
      hiveId: session.hiveId,
      at: new Date().toISOString(),
      actor: bee?.name ?? '已移除的 Bot',
      action: request.summary,
      basis,
    });
  }

  #push(session: LiveSession, item: SessionItem): void {
    session.items.push(item);
    this.notify.session(toPublic(session));
  }

  #finishTool(session: LiveSession, callId: string, state: 'done' | 'failed' | 'denied'): void {
    const item = session.items.find((candidate) => candidate.id === callId);
    // 已经标成“被拒绝”的，不再改成失败。
    if (item?.kind === 'tool' && item.state === 'running') item.state = state;
    this.notify.session(toPublic(session));
  }

  #end(session: LiveSession, status: 'idle' | 'failed', activity: string): void {
    session.running = false;
    for (const item of session.items) {
      if (item.kind === 'tool' && item.state === 'running') item.state = 'failed';
    }
    this.#setStatus(session, status, activity);
  }

  #setStatus(session: LiveSession, status: Bee['status'], activity: string): void {
    this.hives.setBeeStatus(session.hiveId, session.beeId, { status, activity });
    this.notify.session(toPublic(session));
    this.notify.hives(this.hives.snapshot.hives);
  }
}

function toPublic({ hiveId, beeId, running, items }: LiveSession): Session {
  return { hiveId, beeId, running, items: items.map((item) => ({ ...item })) };
}
