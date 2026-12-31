import { execFile } from 'node:child_process';
import { constants, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { access, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { type DetectedRuntime, RUNTIMES, type RuntimeDefinition } from '@shared/agents';
import { refreshShellPath, shellPath } from './shell-path';

const run = promisify(execFile);
const VERSION_TIMEOUT_MS = 5_000;

/** nvm 每个 Node 版本各有一个目录，新的排在前面。 */
function nvmFolders(home: string): string[] {
  const root = join(home, '.nvm/versions/node');
  try {
    return readdirSync(root)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((version) => join(root, version, 'bin'));
  } catch {
    return [];
  }
}

/** `npm install -g` 把命令放在 Node 自己的目录里。PATH 里常常只有 node 的链接，没有那个目录。 */
function npmFolders(directories: string[], home: string): string[] {
  const found: string[] = [];
  for (const directory of directories) {
    try {
      found.push(dirname(realpathSync(join(directory, 'node'))));
    } catch {
      // 这里没有 node。
    }
  }
  try {
    const prefix = /^\s*prefix\s*=\s*"?([^"\r\n]+?)"?\s*$/m.exec(
      readFileSync(join(home, '.npmrc'), 'utf8'),
    )?.[1];
    if (prefix) found.push(join(prefix.replace(/^(~|\$\{?HOME\}?)(?=\/|$)/, home), 'bin'));
  } catch {
    // 没有这个文件。
  }
  return found;
}

/** 从访达启动的 macOS 应用拿不到 shell 里的 PATH，所以补上常见安装位置。 */
export function searchPath(path = process.env.PATH ?? '', home = homedir()): string[] {
  const extra =
    process.platform === 'win32'
      ? [
          join(home, '.local', 'bin'),
          join(home, 'AppData', 'Roaming', 'npm'),
          join(home, 'AppData', 'Local', 'hermes', 'bin'),
        ]
      : [
          join(home, '.local/bin'),
          join(home, '.bun/bin'),
          join(home, '.npm-global/bin'),
          join(home, '.kimi-code/bin'),
          join(home, '.volta/bin'),
          join(home, 'Library/pnpm'),
          join(home, '.local/share/pnpm'),
          ...nvmFolders(home),
          '/opt/homebrew/bin',
          '/usr/local/bin',
        ];
  const all = [...path.split(delimiter).filter(Boolean), ...shellPath(), ...extra];
  if (process.platform !== 'win32') all.push(...npmFolders(all, home));
  return [...new Set(all)];
}

export async function findCommand(
  command: string,
  directories: string[],
): Promise<string | undefined> {
  const names = process.platform === 'win32' ? [`${command}.exe`, `${command}.cmd`] : [command];
  for (const candidate of directories.flatMap((directory) =>
    names.map((name) => join(directory, name)),
  )) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // 继续找下一个目录。
    }
  }
  return undefined;
}

/** 怎么启动一个代理。命令是 `.cmd` 时没有 `args`，要再读出真正的脚本。 */
export interface Located {
  path: string;
  /** 桌面应用自带的，写应用的名字。 */
  app?: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
}

/** 桌面版把同一个代理装在应用里面，没有放到 PATH。 */
const DESKTOP: Record<string, { app: RegExp; script: string }> = {
  dsh: {
    app: /^(dsh|deepseek)/i,
    script: join('app', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  },
};

function applicationFolders(): string[] {
  const { env, platform } = process;
  if (platform === 'darwin') return ['/Applications', join(homedir(), 'Applications')];
  if (platform !== 'win32') return [];
  const folders: string[] = [];
  if (env.LOCALAPPDATA) folders.push(join(env.LOCALAPPDATA, 'Programs'));
  if (env.ProgramFiles) folders.push(env.ProgramFiles);
  return folders;
}

async function findDesktop(id: string, folders: string[]): Promise<Located | undefined> {
  const desktop = DESKTOP[id];
  if (!desktop) return undefined;
  for (const folder of folders) {
    for (const entry of await readdir(folder).catch(() => [])) {
      if (!desktop.app.test(entry)) continue;
      const mac = process.platform !== 'win32';
      const app = basename(entry, '.app');
      const root = join(folder, entry);
      const path = mac ? join(root, 'Contents/MacOS', app) : join(root, `${app}.exe`);
      const script = join(root, mac ? 'Contents/Resources' : 'resources', desktop.script);
      try {
        await Promise.all([access(path, constants.X_OK), access(script)]);
      } catch {
        continue;
      }
      // 用应用自己的程序当 Node，里面的原生模块才对得上版本，也不要求用户装 Node。
      return { path, app, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } };
    }
  }
  return undefined;
}

/** 先找命令，再找桌面版自带的。 */
export async function locate(
  runtime: { id: string; command: string },
  directories = searchPath(),
  folders = applicationFolders(),
): Promise<Located | undefined> {
  const path = await findCommand(runtime.command, directories);
  if (!path) return findDesktop(runtime.id, folders);
  return /\.cmd$/i.test(path) ? { path } : { path, args: [] };
}

export async function detectRuntime(
  runtime: RuntimeDefinition,
  directories = searchPath(),
  folders = applicationFolders(),
): Promise<DetectedRuntime> {
  const located = await locate(runtime, directories, folders);
  if (!located) return { ...runtime, installed: false };
  const { path, app, args, env } = located;
  const found = { ...runtime, installed: true, path, ...(app ? { app } : {}) };
  // Node 不能直接执行 .cmd，只报告已安装，不读版本。
  if (!args) return found;
  try {
    const { stdout } = await run(path, [...args, '--version'], {
      timeout: VERSION_TIMEOUT_MS,
      env: { ...process.env, PATH: directories.join(delimiter), ...env },
    });
    const version = stdout.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0];
    return { ...found, ...(version ? { version } : {}) };
  } catch {
    // 装了但读不出版本，仍然算已安装。
    return found;
  }
}

export async function detectRuntimes(): Promise<DetectedRuntime[]> {
  await refreshShellPath();
  const directories = searchPath();
  return Promise.all(RUNTIMES.map((runtime) => detectRuntime(runtime, directories)));
}
