import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { type DetectedRuntime, RUNTIMES, type RuntimeDefinition } from '@shared/agents';

const run = promisify(execFile);
const VERSION_TIMEOUT_MS = 5_000;

/** 从访达启动的 macOS 应用拿不到 shell 里的 PATH，所以补上常见安装位置。 */
export function searchPath(path = process.env.PATH ?? '', home = homedir()): string[] {
  const extra = [
    join(home, '.local/bin'),
    join(home, '.bun/bin'),
    join(home, '.npm-global/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  return [...new Set([...path.split(delimiter).filter(Boolean), ...extra])];
}

async function findCommand(command: string, directories: string[]): Promise<string | undefined> {
  for (const directory of directories) {
    const candidate = join(directory, command);
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // 继续找下一个目录。
    }
  }
  return undefined;
}

export async function detectRuntime(
  runtime: RuntimeDefinition,
  directories = searchPath(),
): Promise<DetectedRuntime> {
  const path = await findCommand(runtime.command, directories);
  if (!path) return { ...runtime, installed: false };
  try {
    const { stdout } = await run(path, ['--version'], {
      timeout: VERSION_TIMEOUT_MS,
      env: { ...process.env, PATH: directories.join(delimiter) },
    });
    const version = stdout.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0];
    return { ...runtime, installed: true, path, ...(version ? { version } : {}) };
  } catch {
    // 装了但读不出版本，仍然算已安装。
    return { ...runtime, installed: true, path };
  }
}

export function detectRuntimes(): Promise<DetectedRuntime[]> {
  const directories = searchPath();
  return Promise.all(RUNTIMES.map((runtime) => detectRuntime(runtime, directories)));
}
