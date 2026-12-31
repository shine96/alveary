import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SessionItem } from '@shared/session';
import { z } from 'zod';

const SAVE_DELAY_MS = 1000;

const id = z.string().max(300);
const text = z.string();
const said = { id, beeId: id, text };
const item = z.discriminatedUnion('kind', [
  z.object({
    id,
    kind: z.literal('user'),
    text,
    skill: text.optional(),
    thumbnails: z.array(text.startsWith('data:image/')),
    files: z.array(text).optional(),
  }),
  z.object({ ...said, kind: z.literal('agent'), writing: z.boolean().optional() }),
  z.object({ ...said, kind: z.literal('error') }),
  z.object({
    ...said,
    kind: z.literal('thinking'),
    state: z.enum(['running', 'done']),
    seconds: z.number(),
  }),
  z.object({
    ...said,
    kind: z.literal('team'),
    to: id,
    act: z.enum(['assign', 'claim', 'tell']),
  }),
  z.object({
    id,
    kind: z.literal('tool'),
    beeId: id,
    summary: text,
    state: z.enum(['running', 'done', 'failed', 'denied']),
  }),
  z.object({
    id,
    kind: z.literal('approval'),
    beeId: id,
    summary: text,
    rule: text,
    state: z.enum(['pending', 'allowed', 'denied']),
  }),
]);

const conversationFile = z.object({
  version: z.literal(1),
  hiveId: id,
  threadId: id,
  items: z.array(item),
  /** 每个 Bot 在代理那边的会话 id，用来接着上次说。 */
  resume: z.record(z.string(), z.string()),
});

export interface Conversation {
  hiveId: string;
  threadId: string;
  items: SessionItem[];
  resume: Map<string, string>;
}

type Key = Pick<Conversation, 'hiveId' | 'threadId'>;

/** 退出时还没做完的事，重新打开后都已经停下。 */
function settle(one: SessionItem): SessionItem {
  if (one.kind === 'tool' && one.state === 'running') return { ...one, state: 'failed' };
  if (one.kind === 'agent' && one.writing) return { ...one, writing: false };
  if (one.kind === 'thinking') return { ...one, state: 'done' };
  if (one.kind === 'approval' && one.state === 'pending') return { ...one, state: 'denied' };
  return one;
}

/**
 * 每段对话存成一个文件。执行时变化很频繁，所以攒一秒写一次。
 * 写盘用同步的：退出前必须写完，而退出时等不了异步操作。
 */
export class ConversationStore {
  readonly #dirty = new Map<string, Conversation>();
  #timer: NodeJS.Timeout | undefined;

  constructor(private readonly folder: string) {}

  load(): Conversation[] {
    let names: string[];
    try {
      names = readdirSync(this.folder).filter((name) => name.endsWith('.json'));
    } catch {
      return [];
    }
    return names.flatMap((name) => {
      const path = join(this.folder, name);
      try {
        const saved = conversationFile.parse(JSON.parse(readFileSync(path, 'utf8')));
        const items = (saved.items as SessionItem[]).map(settle);
        return [{ ...saved, items, resume: new Map(Object.entries(saved.resume)) }];
      } catch (error) {
        console.error('Failed to read a conversation', error);
        try {
          // 读不懂的不能覆盖掉，改名留给用户。
          renameSync(path, `${path}.corrupt-${Date.now()}`);
        } catch {
          // 文件可能只是暂时打不开，留在原处。
        }
        return [];
      }
    });
  }

  save(conversation: Conversation): void {
    this.#dirty.set(this.#path(conversation), conversation);
    this.#timer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    for (const [path, { hiveId, threadId, items, resume }] of this.#dirty) {
      const value = { version: 1, hiveId, threadId, items, resume: Object.fromEntries(resume) };
      try {
        mkdirSync(this.folder, { recursive: true });
        // 对话里可能有私人内容，只让当前用户读。
        writeFileSync(`${path}.tmp`, JSON.stringify(value), { mode: 0o600 });
        renameSync(`${path}.tmp`, path);
      } catch (error) {
        console.error('Failed to save a conversation', error);
      }
    }
    this.#dirty.clear();
  }

  remove(key: Key): void {
    const path = this.#path(key);
    this.#dirty.delete(path);
    rmSync(path, { force: true });
  }

  #path({ hiveId, threadId }: Key): string {
    return join(this.folder, `${encodeURIComponent(hiveId)}.${encodeURIComponent(threadId)}.json`);
  }
}
