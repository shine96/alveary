import { execFile, spawn } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { ReadyUpdate } from '@shared/update';
// Electron 改过的 node:fs 把 app.asar 当成文件夹，删不掉也移不动整个应用。
import { constants, promises, renameSync } from 'original-fs';
import type { Installer } from './updater';

const { access, mkdir, readdir, rename, rm } = promises;
const run = promisify(execFile);

/** 更新留在应用旁边的文件夹。 */
const LEFTOVER = /^\.Alveary-(next|previous)(-\d+)?\.app$/;

/** 等当前进程退出，再打开新版本。路径和参数都作为位置参数传入，不拼进脚本。 */
const REOPEN =
  'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; app="$2"; shift 2; exec open -n "$app" --args "$@"';

/**
 * macOS 自带的更新框架要求开发者证书，我们没有，所以自己替换整个应用。
 * 新版本先复制到应用旁边，保证在同一个磁盘上，替换时只需要改名。
 */
export class MacInstaller implements Installer {
  readonly #bundle: string;
  readonly #next: string;
  readonly #previous: string;

  constructor(
    executable: string,
    private readonly folder: string,
  ) {
    this.#bundle = dirname(dirname(dirname(executable)));
    const parent = dirname(this.#bundle);
    this.#next = join(parent, '.Alveary-next.app');
    // 名字每次不同：万一上次的旧版本没删掉，也不会挡住这次更新。
    this.#previous = join(parent, `.Alveary-previous-${Date.now()}.app`);
  }

  /** 清理上次更新留下的旧版本。 */
  async cleanUp(): Promise<void> {
    const parent = dirname(this.#bundle);
    const names = await readdir(parent).catch(() => []);
    for (const name of names.filter((candidate) => LEFTOVER.test(candidate))) {
      await rm(join(parent, name), { recursive: true, force: true }).catch((error) =>
        console.error('Failed to remove an old version', error),
      );
    }
  }

  async assertWritable(): Promise<void> {
    if (!basename(this.#bundle).endsWith('.app')) throw new Error('找不到应用的位置，不能更新');
    try {
      await access(dirname(this.#bundle), constants.W_OK);
    } catch {
      throw new Error('不能写入应用所在的文件夹。请先把 Alveary 拖进“应用程序”，再重新打开');
    }
  }

  async prepare(file: string): Promise<ReadyUpdate> {
    const mount = join(this.folder, 'mount');
    await rm(this.#next, { recursive: true, force: true });
    await mkdir(mount, { recursive: true });
    try {
      await run('/usr/bin/hdiutil', [
        'attach',
        '-nobrowse',
        '-readonly',
        '-noautoopen',
        '-mountpoint',
        mount,
        file,
      ]);
      try {
        await run('/usr/bin/ditto', [join(mount, 'Alveary.app'), this.#next]);
      } finally {
        await run('/usr/bin/hdiutil', ['detach', '-force', mount]);
      }
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', this.#next]);
    } catch (error) {
      await rm(this.#next, { recursive: true, force: true });
      throw new Error('新版本没能解压，请确认磁盘空间足够', { cause: error });
    }
    return 'install';
  }

  install(relaunch: boolean): void {
    try {
      renameSync(this.#bundle, this.#previous);
    } catch (cause) {
      throw new Error(
        'macOS 不允许替换应用。可以在“系统设置 → 隐私与安全性 → App 管理”里允许 Alveary，或者手动下载',
        { cause },
      );
    }
    try {
      renameSync(this.#next, this.#bundle);
    } catch (cause) {
      renameSync(this.#previous, this.#bundle);
      throw new Error('新版本没能装上，已经恢复原来的版本', { cause });
    }
    if (relaunch) {
      const args = [String(process.pid), this.#bundle, ...process.argv.slice(1)];
      spawn('/bin/sh', ['-c', REOPEN, 'sh', ...args], { detached: true, stdio: 'ignore' }).unref();
    }
  }
}

/** 静默运行安装程序，它会等应用退出，并装到原来的位置。 */
export class WindowsInstaller implements Installer {
  #setup: string | undefined;

  constructor(private readonly folder: string) {}

  async assertWritable(): Promise<void> {}

  async prepare(file: string): Promise<ReadyUpdate> {
    // 换个名字，更新器清理下载文件时才不会删掉它。
    const setup = join(this.folder, 'setup.exe');
    await rename(file, setup);
    this.#setup = setup;
    return 'install';
  }

  install(relaunch: boolean): void {
    if (!this.#setup) throw new Error('安装程序不见了，请重新检查更新');
    const args = ['/S', '--updated', ...(relaunch ? ['--force-run'] : [])];
    const child = spawn(this.#setup, args, { detached: true, stdio: 'ignore' });
    child.on('error', (error) => console.error('Installer did not start', error));
    child.unref();
  }
}
