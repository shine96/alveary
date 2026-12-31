import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Bee,
  type Bot,
  type Hive,
  hiveAction,
  hiveFile,
  type WaggleMessage,
} from '@shared/hive';
import type { DispatchResult, HivesSnapshot } from '@shared/ipc';
import { defaultRules } from '@shared/rules';
import { summarizeSoul } from '@shared/soul';
import { writeJson } from '../json-file';
import type { AuditLog } from './audit-log';
import { type HiveData, HiveError, reduce, updateMember } from './reducer';
import type { SoulStore } from './soul-store';

type BeeActivity = Pick<Bee, 'status' | 'activity'>;

export class HiveStore {
  #hives: Hive[] = [];
  #bots: Bot[] = [];
  #corruptBackup: string | undefined;
  /** Bot 在自己的对话里的状态，不保存。 */
  readonly #soloStatus = new Map<string, BeeActivity>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly audit: AuditLog,
    private readonly souls: SoulStore,
    /** 只接受用户在系统对话框里选过的文件夹。 */
    private readonly isPickedFolder: (folder: string) => boolean,
    /** 每个 Bot 在里面有一个自己的工作文件夹。不能和 SOUL.md 放在一起，否则 Bot 能改写自己的角色。 */
    private readonly workspaces: string,
  ) {}

  get snapshot(): HivesSnapshot {
    return {
      hives: this.#hives,
      bots: this.#bots,
      solos: this.#bots.map((bot) => this.#solo(bot)),
      ...(this.#corruptBackup ? { corruptBackup: this.#corruptBackup } : {}),
    };
  }

  /** 不加入项目也能和 Bot 对话：当作只有它自己、用默认规则的项目，会话和权限不用另写一套。 */
  #solo(bot: Bot): Hive {
    const state = this.#soloStatus.get(bot.id) ?? { status: 'idle', activity: '' };
    const { access, ...profile } = bot;
    return {
      id: bot.id,
      name: bot.name,
      goal: '',
      folder: join(this.workspaces, bot.id),
      paused: false,
      mode: 'orchestrate',
      at: '1970-01-01T00:00:00.000Z',
      bees: [{ ...profile, ...state }],
      waggle: [],
      memories: [],
      decisions: [],
      rules: defaultRules(),
      ...(access ? { access: { [bot.id]: access } } : {}),
    };
  }

  /** 按 id 找项目，或某个 Bot 自己的对话空间。 */
  find(id: unknown): Hive | undefined {
    const bot = this.#bots.find((candidate) => candidate.id === id);
    return bot ? this.#solo(bot) : this.#hives.find((candidate) => candidate.id === id);
  }

  /** 找到文件夹。Bot 自己的工作文件夹用到时才创建。 */
  async openFolder(id: unknown): Promise<string | undefined> {
    const folder = this.find(id)?.folder;
    if (folder && this.#bots.some((bot) => bot.id === id)) await mkdir(folder, { recursive: true });
    return folder;
  }

  async load(): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    try {
      const saved = hiveFile.parse(JSON.parse(text));
      const hives = saved.hives.map(settle);
      this.#use(saved.bots ? { hives, bots: saved.bots } : collectBots(hives));
    } catch {
      // 读不懂的数据不能覆盖掉，改名留给用户。
      const backup = `${this.file}.corrupt-${Date.now()}`;
      await rename(this.file, backup);
      this.#corruptBackup = backup;
    }
    await this.syncSouls();
  }

  /** 重新读一遍 SOUL.md，用户可能在别处改过。没有这个文件的 Bot 补上一份。 */
  syncSouls(): Promise<void> {
    const next = this.#queue.then(async () => {
      for (const bee of this.#bots) {
        const soul = await this.souls.read(bee.id);
        if (soul === null) await this.souls.write(bee.id, bee.instructions);
        else if (soul !== bee.instructions) this.#setSoul(bee.id, soul);
      }
    });
    // 读不到时继续用上次的内容，不影响其他功能。
    this.#queue = next.catch((error) => console.error('Failed to read SOUL.md', error));
    return next.catch(() => undefined);
  }

  #use({ hives, bots }: HiveData): void {
    this.#hives = hives;
    this.#bots = bots;
  }

  #write(): Promise<void> {
    // 旧版本必须读到 `sample`，否则热更新退回旧版时会把整个文件当成损坏。
    const hives = this.#hives.map((hive) => ({ ...hive, sample: false }));
    return writeJson(this.file, { version: 1, hives, bots: this.#bots });
  }

  /** 找不到这个 Bot 时返回 `null`。 */
  soulPath(beeId: unknown): string | null {
    const bee = this.#bots.find((candidate) => candidate.id === beeId);
    return bee ? this.souls.pathOf(bee.id) : null;
  }

  #setSoul(beeId: string, soul: string): void {
    const role = summarizeSoul(soul);
    const change = { instructions: soul, ...(role ? { role } : {}) };
    this.#use({
      bots: this.#bots.map((bot) => (bot.id === beeId ? { ...bot, ...change } : bot)),
      hives: updateMember(this.#hives, beeId, change),
    });
  }

  /** 会话运行时更新 Bot 的状态。只改内存，下次保存时一并写入。 */
  setBeeStatus(hiveId: string, beeId: string, change: BeeActivity): void {
    if (hiveId === beeId) this.#soloStatus.set(beeId, change);
    this.#hives = this.#hives.map((hive) =>
      hive.id === hiveId
        ? {
            ...hive,
            bees: hive.bees.map((bee) => (bee.id === beeId ? { ...bee, ...change } : bee)),
          }
        : hive,
    );
  }

  /** 把 Bot 之间的消息记进 Waggle。和用户的改动排在同一个队列里写盘。 */
  recordMessage(
    hiveId: string,
    message: Pick<WaggleMessage, 'from' | 'to' | 'kind' | 'text'>,
  ): Promise<void> {
    const next = this.#queue.then(async () => {
      const entry = {
        ...message,
        id: randomUUID(),
        at: new Date().toISOString(),
        text: message.text.slice(0, 4000),
      };
      this.#hives = this.#hives.map((hive) =>
        hive.id === hiveId ? { ...hive, waggle: [...hive.waggle, entry] } : hive,
      );
      await this.#write();
    });
    this.#queue = next.catch((error) => console.error('Failed to record a message', error));
    return next.catch(() => undefined);
  }

  dispatch(input: unknown): Promise<DispatchResult> {
    const next = this.#queue.then(() => this.#run(input));
    this.#queue = next.catch(() => undefined);
    return next;
  }

  /** 写入有变化的角色定义，返回已经移除的 Bot。 */
  async #saveSouls(previous: Bot[], next: Bot[]): Promise<string[]> {
    const before = new Map(previous.map((bee) => [bee.id, bee.instructions]));
    for (const bee of next) {
      if (before.get(bee.id) !== bee.instructions) {
        await this.souls.write(bee.id, bee.instructions);
      }
      before.delete(bee.id);
    }
    return [...before.keys()];
  }

  async #run(input: unknown): Promise<DispatchResult> {
    const parsed = hiveAction.safeParse(input);
    if (!parsed.success) return { ok: false, message: '填写的内容为空或太长，请检查后重试' };
    if (parsed.data.type === 'hive.create' && !this.isPickedFolder(parsed.data.folder)) {
      return { ok: false, message: '请重新选择项目文件夹' };
    }
    const now = new Date().toISOString();
    const previous: HiveData = { hives: this.#hives, bots: this.#bots };
    try {
      const next = reduce(previous, parsed.data, { now, newId: randomUUID });
      // 马上换成新数据，等待写盘期间会话对 Bot 状态的更新才不会丢。
      this.#use(next);
      // 先记审计：宁可多一条没生效的记录，也不能有没记录的改动。
      for (const hiveId of next.auditTo) {
        const entry = { actor: 'user', action: next.audit, basis: '你的操作' };
        await this.audit.append({ hiveId, at: now, ...entry });
      }
      const removed = await this.#saveSouls(previous.bots, next.bots);
      await this.#write();
      for (const beeId of removed) {
        this.#soloStatus.delete(beeId);
        await this.souls.remove(beeId).catch((error) => console.error(error));
        // 只删空的，里面有文件就留给用户。
        await rmdir(join(this.workspaces, beeId)).catch(() => undefined);
      }
      return { ok: true, id: next.id, ...this.snapshot };
    } catch (error) {
      if (error instanceof HiveError) return { ok: false, message: error.message };
      this.#use(previous);
      console.error('Failed to apply hive action', error);
      return { ok: false, message: '没能保存到磁盘，请检查磁盘空间和权限' };
    }
  }
}

/** 旧数据的 Bot 只存在项目里，收集成独立的 Bot。不同项目里重名的加上编号。 */
function collectBots(hives: Hive[]): HiveData {
  const bots: Bot[] = [];
  let renamed = hives;
  for (const bee of hives.flatMap((hive) => hive.bees)) {
    let name = bee.name;
    for (let number = 2; bots.some((bot) => bot.name === name); number += 1) {
      name = `${bee.name.slice(0, 36)}-${number}`;
    }
    const { id, instructions, icon, runtimeId, model, role } = bee;
    bots.push({ id, name, instructions, icon, runtimeId, model, role });
    if (name !== bee.name) renamed = updateMember(renamed, id, { name });
  }
  return { hives: renamed, bots };
}

/** 旧数据的角色和职责说明是分开的两项，合成一份角色定义。 */
function mergeRole(bee: Bee): Bee {
  if (summarizeSoul(bee.instructions) === bee.role) return bee;
  return { ...bee, instructions: [bee.role, bee.instructions].filter(Boolean).join('\n\n') };
}

/** 上次退出时正在执行的 Bot，重新打开后都已经停下。 */
function settle(hive: Hive): Hive {
  return {
    ...hive,
    bees: hive.bees
      .map(mergeRole)
      .map((bee) =>
        bee.status === 'idle' || bee.waitingFor
          ? bee
          : { ...bee, status: 'idle', activity: '上次的工作已停下' },
      ),
  };
}
