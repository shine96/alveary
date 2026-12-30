import { createHash } from 'node:crypto';
// 这里读的是应用代码包里面的文件，需要 Electron 对 asar 的支持。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// 代码包本身要当成普通文件处理，Electron 改过的 node:fs 会把 .asar 当成文件夹。
import raw from 'original-fs';
import { isNewer } from './manifest';

/** 构建时写在 out/renderer/app.json 里。 */
export interface AppInfo {
  version: string;
  /** Electron、Claude Code 和启动程序的指纹。相同才能只换应用代码。 */
  shell: string;
}

interface CodePackage {
  version: string;
  sha256: string;
  /** 界面成功显示过。 */
  confirmed: boolean;
  attempts: number;
}

interface CodeState {
  shell: string;
  active: CodePackage | null;
  /** 新代码启动不了时退回这一份。 */
  previous: CodePackage | null;
  /** 启动不了的版本，不再自动安装。 */
  failed: string | null;
}

/** 启动这么多次都没显示出界面，就退回上一份。留一次余地给启动途中断电之类的意外。 */
const MAX_ATTEMPTS = 2;

/** `root` 是 out 文件夹，可以在 asar 里面。 */
export function readAppInfo(root: string): AppInfo {
  const { version, shell } = JSON.parse(readFileSync(join(root, 'renderer', 'app.json'), 'utf8'));
  if (typeof version !== 'string' || typeof shell !== 'string') {
    throw new Error('app.json is invalid');
  }
  return { version, shell };
}

/** 主进程和 preload 完全相同，就只需要重新加载界面。 */
export function sameMainCode(left: string, right: string): boolean {
  const contents = (root: string) =>
    ['main', 'preload'].flatMap((name) =>
      readdirSync(join(root, name), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .sort()
        .map((file) => [file.slice(root.length), readFileSync(file, 'utf8')]),
    );
  return JSON.stringify(contents(left)) === JSON.stringify(contents(right));
}

/** 热更新下载的应用代码。每个版本一个 asar 文件，另有一个文件记录用哪一份。 */
export class CodeStore {
  #state: CodeState;

  constructor(
    private readonly folder: string,
    private readonly builtin: AppInfo,
  ) {
    this.#state = this.#load();
  }

  get failedVersion(): string | null {
    return this.#state.failed;
  }

  /** 选出这次启动用的代码。返回 `null` 表示用安装包自带的。 */
  choose(): string | null {
    while (this.#state.active) {
      const { active } = this.#state;
      if (!isNewer(active.version, this.builtin.version)) {
        // 装过更新的完整安装包，下载的代码已经过时。
        this.#save({ shell: this.builtin.shell, active: null, previous: null, failed: null });
      } else if (!active.confirmed && active.attempts >= MAX_ATTEMPTS) {
        this.fail();
      } else if (!this.#isIntact(active)) {
        this.#save({ ...this.#state, active: this.#state.previous, previous: null });
      } else {
        if (!active.confirmed) {
          this.#save({ ...this.#state, active: { ...active, attempts: active.attempts + 1 } });
        }
        return this.rootOf(active.version);
      }
    }
    return null;
  }

  /** 正在用的代码启动不了，下次用上一份。 */
  fail(): void {
    const { active, previous } = this.#state;
    this.#save({
      ...this.#state,
      active: previous,
      previous: null,
      failed: active?.version ?? null,
    });
  }

  /** 这个版本的界面已经显示出来了。 */
  confirm(version: string): void {
    const { active } = this.#state;
    if (active?.version !== version || active.confirmed) return;
    this.#save({ ...this.#state, active: { ...active, confirmed: true } });
  }

  /** 收下校验过的代码包，从下次启动开始使用。 */
  stage(file: string, version: string, sha256: string): string {
    raw.mkdirSync(this.folder, { recursive: true });
    raw.renameSync(file, this.#fileOf(version));
    const { active, previous } = this.#state;
    this.#save({
      ...this.#state,
      active: { version, sha256, confirmed: false, attempts: 0 },
      previous: active?.confirmed ? active : previous,
    });
    return this.rootOf(version);
  }

  rootOf(version: string): string {
    return join(this.#fileOf(version), 'out');
  }

  /** 删掉不再使用的代码包。只在启动时调用，那时没有别的代码包被打开。 */
  cleanUp(): void {
    const { active, previous } = this.#state;
    const keep = [active, previous].flatMap((item) => (item ? [`${item.version}.asar`] : []));
    if (!raw.existsSync(this.folder)) return;
    for (const name of raw.readdirSync(this.folder)) {
      if (!name.endsWith('.asar') || keep.includes(name)) continue;
      try {
        raw.rmSync(join(this.folder, name), { force: true });
      } catch (error) {
        console.error('Failed to remove old code', error);
      }
    }
  }

  #fileOf(version: string): string {
    return join(this.folder, `${version}.asar`);
  }

  #isIntact({ version, sha256 }: CodePackage): boolean {
    try {
      const content = raw.readFileSync(this.#fileOf(version));
      return createHash('sha256').update(content).digest('hex') === sha256;
    } catch {
      return false;
    }
  }

  #load(): CodeState {
    const empty = { shell: this.builtin.shell, active: null, previous: null, failed: null };
    try {
      const state: unknown = JSON.parse(raw.readFileSync(join(this.folder, 'state.json'), 'utf8'));
      return isState(state) && state.shell === this.builtin.shell ? state : empty;
    } catch {
      return empty;
    }
  }

  #save(state: CodeState): void {
    this.#state = state;
    raw.mkdirSync(this.folder, { recursive: true });
    const path = join(this.folder, 'state.json');
    raw.writeFileSync(`${path}.tmp`, JSON.stringify(state));
    raw.renameSync(`${path}.tmp`, path);
  }
}

// 启动程序要尽量小，所以不用 zod。
function isState(value: unknown): value is CodeState {
  const state = value as CodeState | null;
  return (
    typeof state?.shell === 'string' &&
    isPackage(state.active) &&
    isPackage(state.previous) &&
    (state.failed === null || typeof state.failed === 'string')
  );
}

function isPackage(value: unknown): value is CodePackage | null {
  if (value === null) return true;
  const item = value as CodePackage | undefined;
  return (
    // 版本号会拼进文件路径。
    /^\d+\.\d+\.\d+$/.test(String(item?.version)) &&
    typeof item?.sha256 === 'string' &&
    typeof item.confirmed === 'boolean' &&
    typeof item.attempts === 'number'
  );
}
