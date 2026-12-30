import { createHash } from 'node:crypto';
import { mkdir, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReadyUpdate, UpdateState } from '@shared/update';
import { findRelease, isNewer, type Release } from './manifest';

/** 各系统替换应用的办法。出错时抛出能给用户看的 Error。 */
export interface Installer {
  /** 下载之前先确认这个位置能更新。 */
  assertWritable(): Promise<void>;
  /** 校验过的安装包交给它，准备到随时可以安装。 */
  prepare(file: string, release: Release): Promise<ReadyUpdate>;
  /** 必须是同步的：应用退出时也会调用它。 */
  install(relaunch: boolean, kind: ReadyUpdate): void;
}

interface UpdaterOptions {
  currentVersion(): string;
  releasesUrl: string;
  /** 安装包文件名里的平台，例如 `mac-x64`。 */
  target: string;
  folder: string;
  fetch(url: string, init: { signal: AbortSignal }): Promise<Response>;
  installer: Installer;
  /** 热更新。外壳没变的版本优先用它，只下载几 MB。 */
  code?: { target: string; installer: Installer; failedVersion(): string | null };
  /** 界面已经显示出来。 */
  onInterfaceReady?(): void;
  notify(state: UpdateState): void;
  stallMs?: number;
}

const STALL_MS = 60_000;

export class Updater {
  #state: UpdateState = { status: 'idle' };
  #ready: Installer | undefined;

  constructor(private readonly options: UpdaterOptions) {}

  get state(): UpdateState {
    return this.#state;
  }

  /** 检查，有新版本就下载并准备好。正在进行或已经就绪时什么也不做。 */
  async check(): Promise<void> {
    if (['checking', 'downloading', 'ready'].includes(this.#state.status)) return;
    this.#set({ status: 'checking' });
    try {
      const update = await this.#findUpdate();
      if (!update) {
        this.#set({ status: 'latest' });
        return;
      }
      const { release, installer } = update;
      await installer.assertWritable();
      const file = await this.#download(release);
      const kind = await installer.prepare(file, release);
      await rm(file, { force: true, maxRetries: 3 }).catch(() => undefined);
      this.#ready = installer;
      this.#set({ status: 'ready', version: release.version, kind });
    } catch (error) {
      console.error('Update failed', error);
      this.#set({ status: 'failed', message: describe(error) });
    }
  }

  interfaceReady(): void {
    this.options.onInterfaceReady?.();
  }

  /** 返回是否需要退出应用。失败时旧版本保持可用。 */
  install(relaunch: boolean): boolean {
    if (this.#state.status !== 'ready' || !this.#ready) return false;
    const { kind } = this.#state;
    try {
      this.#ready.install(relaunch, kind);
      this.#state = { status: kind === 'reload' ? 'latest' : 'idle' };
      return kind !== 'reload';
    } catch (error) {
      console.error('Install failed', error);
      this.#set({ status: 'failed', message: describe(error) });
      return false;
    }
  }

  async #findUpdate(): Promise<{ release: Release; installer: Installer } | null> {
    const { releasesUrl, target, code, installer } = this.options;
    const response = await this.options.fetch(`${releasesUrl}/latest/download/SHA256SUMS.txt`, {
      signal: AbortSignal.timeout(this.options.stallMs ?? STALL_MS),
    });
    if (!response.ok) throw new Error(`检查更新失败，服务器返回 ${response.status}`);
    const checksums = await response.text();
    const packed = code ? findRelease(checksums, code.target) : null;
    const release = packed ?? findRelease(checksums, target);
    const current = this.options.currentVersion();
    if (!release || !isNewer(release.version, current)) return null;
    if (release.version === code?.failedVersion()) {
      throw new Error(`${release.version} 启动不了，已经退回 ${current}。下一个版本会照常更新`);
    }
    return { release, installer: packed && code ? code.installer : installer };
  }

  async #download({ version, file, sha256 }: Release): Promise<string> {
    this.#set({ status: 'downloading', version, percent: 0 });
    // 只留这一次的文件，上次没下完的一并清掉。
    await rm(this.options.folder, { recursive: true, force: true });
    await mkdir(this.options.folder, { recursive: true });

    const abort = new AbortController();
    const stallMs = this.options.stallMs ?? STALL_MS;
    let stall = setTimeout(() => abort.abort(), stallMs);
    const path = join(this.options.folder, file);
    const output = await open(path, 'w');
    try {
      const response = await this.options.fetch(
        `${this.options.releasesUrl}/download/v${version}/${file}`,
        { signal: abort.signal },
      );
      if (!response.ok || !response.body) {
        throw new Error(`下载更新失败，服务器返回 ${response.status}`);
      }
      const total = Number(response.headers.get('content-length')) || 0;
      const hash = createHash('sha256');
      let received = 0;
      let percent = 0;
      for await (const chunk of response.body) {
        clearTimeout(stall);
        stall = setTimeout(() => abort.abort(), stallMs);
        hash.update(chunk);
        await output.writeFile(chunk);
        received += chunk.byteLength;
        const next = total ? Math.min(100, Math.floor((received / total) * 100)) : 0;
        if (next !== percent) {
          percent = next;
          this.#set({ status: 'downloading', version, percent });
        }
      }
      if (hash.digest('hex') !== sha256) throw new Error('下载的文件校验不通过，没有安装');
      return path;
    } catch (error) {
      await rm(path, { force: true }).catch(() => undefined);
      throw error;
    } finally {
      clearTimeout(stall);
      await output.close();
    }
  }

  #set(state: UpdateState): void {
    this.#state = state;
    this.options.notify(state);
  }
}

function describe(error: unknown): string {
  // 我们自己抛的都是中文，其余的是网络或文件系统的英文错误。
  const message = error instanceof Error ? error.message : '';
  return /[\u4e00-\u9fff]/.test(message) ? message : '没能连上更新服务器，请检查网络后再试';
}
