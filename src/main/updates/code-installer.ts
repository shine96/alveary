import type { ReadyUpdate } from '@shared/update';
import { app } from 'electron';
import { type AppInfo, type CodeStore, readAppInfo, sameMainCode } from './code-store';
import type { Release } from './manifest';
import type { Installer } from './updater';

/** 热更新：只换应用代码。主进程没变时只重新加载界面，正在执行的 Bot 不受影响。 */
export class CodeInstaller implements Installer {
  #staged: { root: string; info: AppInfo } | undefined;

  constructor(
    private readonly store: CodeStore,
    /** 正在运行的主进程代码所在的 out 文件夹。 */
    private readonly runningRoot: string,
    private readonly showInterface: (root: string, info: AppInfo) => void,
  ) {}

  async assertWritable(): Promise<void> {}

  async prepare(file: string, { version, sha256 }: Release): Promise<ReadyUpdate> {
    const root = this.store.stage(file, version, sha256);
    this.#staged = { root, info: readAppInfo(root) };
    return sameMainCode(this.runningRoot, root) ? 'reload' : 'restart';
  }

  install(relaunch: boolean, kind: ReadyUpdate): void {
    // 退出时不用做什么，下次启动会用新代码。
    if (!relaunch || !this.#staged) return;
    if (kind === 'reload') this.showInterface(this.#staged.root, this.#staged.info);
    else app.relaunch();
  }
}
