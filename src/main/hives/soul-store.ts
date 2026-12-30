import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { SOUL_MAX } from '@shared/soul';

/**
 * 每个 Bot 的角色定义，存成 `<文件夹>/<Bot id>/SOUL.md`。
 * 故意不放在项目文件夹里：Bot 默认能改项目里的文件，放进去它就能改写自己的角色。
 */
export class SoulStore {
  constructor(private readonly folder: string) {}

  pathOf(beeId: string): string {
    if (!/^[\w-]+$/.test(beeId)) throw new Error('Invalid bee id');
    return join(this.folder, beeId, 'SOUL.md');
  }

  /** 文件不存在时返回 `null`。用户会直接改这个文件，所以要限制长度。 */
  async read(beeId: string): Promise<string | null> {
    try {
      return (await readFile(this.pathOf(beeId), 'utf8')).trim().slice(0, SOUL_MAX).trim();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async write(beeId: string, soul: string): Promise<void> {
    const path = this.pathOf(beeId);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.tmp`, `${soul}\n`);
    await rename(`${path}.tmp`, path);
  }

  async remove(beeId: string): Promise<void> {
    const path = this.pathOf(beeId);
    await rm(path, { force: true });
    // 用户自己放进去的文件不删。
    await rmdir(dirname(path)).catch(() => undefined);
  }
}
