import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { delimiter } from 'node:path';
import { killTree } from './process';

const TIMEOUT_MS = 5_000;

let known: string[] = [];
let reading: Promise<void> | undefined;

/** 最近一次读到的，用户在终端里会用到的目录。 */
export const shellPath = (): readonly string[] => known;

/**
 * 重新读取用户自己的 PATH。
 * macOS 从访达启动的应用拿不到终端里的 PATH；Windows 上应用开着时新装的命令也要重新读才看得到。
 */
export function refreshShellPath(): Promise<void> {
  reading ??= (process.platform === 'win32' ? readRegistry() : readShell())
    .then((found) => {
      if (found.length > 0) known = found;
    })
    .finally(() => {
      reading = undefined;
    });
  return reading;
}

function output(file: string, args: string[]): Promise<string> {
  return new Promise((done) => {
    const child = spawn(file, args, {
      cwd: homedir(),
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      // 交互式 shell 会抢占启动应用的那个终端，所以放到单独的会话里。
      detached: process.platform !== 'win32',
    });
    let text = '';
    const finish = () => {
      clearTimeout(timer);
      done(text);
    };
    // 启动脚本可能卡住。交互式 shell 不理会 SIGTERM，只能强制结束。
    const timer = setTimeout(() => {
      killTree(child, 'SIGKILL');
      finish();
    }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      text += chunk;
    });
    child.once('error', finish);
    // 有的启动脚本会返回错误码，但内容已经输出了。
    child.once('close', finish);
  });
}

async function readShell(): Promise<string[]> {
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  return parseEnvironment(await output(shell, ['-ilc', '/usr/bin/env']));
}

async function readRegistry(): Promise<string[]> {
  const keys = [
    'HKCU\\Environment',
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
  ];
  const texts = await Promise.all(keys.map((key) => output('reg', ['query', key, '/v', 'Path'])));
  return texts.flatMap((text) => parseRegistry(text, process.env));
}

/** 启动脚本可能先输出别的内容，所以只取 `PATH=` 那一行。 */
export function parseEnvironment(text: string): string[] {
  const line = [...text.matchAll(/^PATH=(.*)$/gm)].at(-1)?.[1] ?? '';
  return line.split(delimiter).filter((entry) => entry.startsWith('/'));
}

export function parseRegistry(text: string, env: NodeJS.ProcessEnv): string[] {
  const value = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/im.exec(text)?.[1] ?? '';
  return value
    .split(';')
    .map((entry) =>
      entry.trim().replace(/%([^%]+)%/g, (whole, name: string) => {
        const key = Object.keys(env).find((one) => one.toLowerCase() === name.toLowerCase());
        return (key && env[key]) || whole;
      }),
    )
    .filter(Boolean);
}
