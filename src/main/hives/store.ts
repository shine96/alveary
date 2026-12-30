import { randomUUID } from 'node:crypto';
import { readFile, rename } from 'node:fs/promises';
import { type Bee, type Hive, hiveAction, hiveFile, type WaggleMessage } from '@shared/hive';
import type { DispatchResult, HivesSnapshot } from '@shared/ipc';
import { summarizeSoul } from '@shared/soul';
import { writeJson } from '../json-file';
import type { AuditLog } from './audit-log';
import { HiveError, reduce } from './reducer';
import type { SoulStore } from './soul-store';

export class HiveStore {
  #hives: Hive[] = [];
  #corruptBackup: string | undefined;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly audit: AuditLog,
    private readonly souls: SoulStore,
    /** 只接受用户在系统对话框里选过的文件夹。 */
    private readonly isPickedFolder: (folder: string) => boolean,
  ) {}

  get snapshot(): HivesSnapshot {
    return {
      hives: this.#hives,
      ...(this.#corruptBackup ? { corruptBackup: this.#corruptBackup } : {}),
    };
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
      this.#hives = hiveFile.parse(JSON.parse(text)).hives.map(settle);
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
      for (const bee of ownBees(this.#hives)) {
        const soul = await this.souls.read(bee.id);
        if (soul === null) await this.souls.write(bee.id, bee.instructions);
        else if (soul !== bee.instructions) this.#setSoul(bee.id, soul);
      }
    });
    // 读不到时继续用上次的内容，不影响其他功能。
    this.#queue = next.catch((error) => console.error('Failed to read SOUL.md', error));
    return next.catch(() => undefined);
  }

  /** 找不到这个 Bot，或它是示例时返回 `null`。 */
  soulPath(beeId: unknown): string | null {
    const bee = ownBees(this.#hives).find((candidate) => candidate.id === beeId);
    return bee ? this.souls.pathOf(bee.id) : null;
  }

  #setSoul(beeId: string, soul: string): void {
    this.#hives = this.#hives.map((hive) => ({
      ...hive,
      bees: hive.bees.map((bee) =>
        bee.id === beeId
          ? { ...bee, instructions: soul, role: summarizeSoul(soul) || bee.role }
          : bee,
      ),
    }));
  }

  /** 会话运行时更新 Bot 的状态。只改内存，下次保存时一并写入。 */
  setBeeStatus(hiveId: string, beeId: string, change: Pick<Bee, 'status' | 'activity'>): void {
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
      await writeJson(this.file, { version: 1, hives: this.#hives });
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
  async #saveSouls(previous: Hive[], next: Hive[]): Promise<string[]> {
    const before = new Map(ownBees(previous).map((bee) => [bee.id, bee.instructions]));
    for (const bee of ownBees(next)) {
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
    const previous = this.#hives;
    try {
      const { hives, hiveId, audit } = reduce(previous, parsed.data, { now, newId: randomUUID });
      // 马上换成新数据，等待写盘期间会话对 Bot 状态的更新才不会丢。
      this.#hives = hives;
      // 先记审计：宁可多一条没生效的记录，也不能有没记录的改动。
      await this.audit.append({ hiveId, at: now, actor: 'user', action: audit, basis: '你的操作' });
      const removed = await this.#saveSouls(previous, hives);
      await writeJson(this.file, { version: 1, hives });
      for (const beeId of removed) {
        await this.souls.remove(beeId).catch((error) => console.error(error));
      }
      return { ok: true, hives: this.#hives, hiveId };
    } catch (error) {
      if (error instanceof HiveError) return { ok: false, message: error.message };
      this.#hives = previous;
      console.error('Failed to apply hive action', error);
      return { ok: false, message: '没能保存到磁盘，请检查磁盘空间和权限' };
    }
  }
}

/** 示例 Bot 不能执行工作，不给它们建文件。 */
function ownBees(hives: Hive[]): Bee[] {
  return hives.filter((hive) => !hive.sample).flatMap((hive) => hive.bees);
}

/** 旧数据的角色和职责说明是分开的两项，合成一份角色定义。 */
function mergeRole(bee: Bee): Bee {
  if (summarizeSoul(bee.instructions) === bee.role) return bee;
  return { ...bee, instructions: [bee.role, bee.instructions].filter(Boolean).join('\n\n') };
}

/** 上次退出时正在执行的 Bot，重新打开后都已经停下。示例的状态是摆出来的，不动。 */
function settle(hive: Hive): Hive {
  const bees = hive.bees.map(mergeRole);
  if (hive.sample) return { ...hive, bees };
  return {
    ...hive,
    bees: bees.map((bee) =>
      bee.status === 'idle' || bee.waitingFor
        ? bee
        : { ...bee, status: 'idle', activity: '上次的工作已停下' },
    ),
  };
}
