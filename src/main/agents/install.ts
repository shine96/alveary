import { type ChildProcess, spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { type AgentInstall, canRun, RUNTIMES, type RuntimeDefinition } from '@shared/agents';
import { findCommand, locate, searchPath } from './detect';
import { stopTree } from './process';
import { refreshShellPath } from './shell-path';

interface Step {
  file: string;
  args: string[];
}

export const NO_NODE = '需要先安装 Node.js（https://nodejs.org），装好后再点“安装”';
const KEPT_LINES = 40;
const MESSAGE_LENGTH = 300;

/** 安装命令全部来自 `RUNTIMES`，界面只能传代理的 id。 */
export async function installStep(
  { install, installWindows }: Pick<RuntimeDefinition, 'install' | 'installWindows'>,
  directories: string[],
  prefix?: string,
): Promise<Step> {
  const windows = process.platform === 'win32';
  const command = (windows && installWindows) || install;
  if (!command) throw new Error('这个代理还不能一键安装');
  const [program, ...args] = command.split(' ');
  if (program === 'npm') {
    const npm = await findCommand('npm', directories);
    const node = await findCommand('node', directories);
    if (!npm || !node) throw new Error(NO_NODE);
    const more = [
      ...args,
      ...(prefix ? ['--prefix', prefix] : []),
      ...['--no-fund', '--no-audit', '--loglevel=http'],
    ];
    if (!windows) return { file: npm, args: more };
    // Node 不能直接执行 npm.cmd，所以运行它里面的脚本。
    const script = join(dirname(npm), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    return { file: node, args: [script, ...more] };
  }
  const url = /https:\/\/[^\s)|]+/.exec(command)?.[0];
  if (!url) throw new Error('这个代理还不能一键安装');
  // 没有终端，不能停下来提问。
  if (windows) {
    const script = `& ([scriptblock]::Create((irm '${url}'))) -NonInteractive`;
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];
    return { file: 'powershell.exe', args: [...args, '-Command', script] };
  }
  const script = 'set -o pipefail; curl -fsSL "$1" | bash -s -- --non-interactive';
  return { file: '/bin/bash', args: ['-c', script, 'install', url] };
}

/** 从输出里挑出最能说明原因的一段。 */
export function failure(lines: string[]): string {
  const errors = lines.filter((line) => /^npm (error|ERR!) |error|failed|✗/i.test(line));
  const useful = errors.filter(
    (line) => !/complete log|npm (error|ERR!) (code|errno|path)/i.test(line),
  );
  const text = (useful.length > 0 ? useful.slice(0, 3) : lines.slice(-2)).join(' ');
  return text.slice(0, MESSAGE_LENGTH) || '安装程序没有说明原因';
}

/** 一键安装。同一个代理同时只装一次，不同的代理可以一起装。 */
export class AgentInstaller {
  readonly #installs = new Map<string, AgentInstall>();
  readonly #children = new Map<string, ChildProcess>();
  readonly #cancelled = new Set<string>();

  constructor(private readonly changed: (installs: AgentInstall[]) => void) {}

  get list(): AgentInstall[] {
    return [...this.#installs.values()];
  }

  /** 装完才返回。失败的原因写在 `list` 里。 */
  async install(id: unknown): Promise<void> {
    const runtime = RUNTIMES.find((candidate) => candidate.id === id);
    if (!runtime || !canRun(runtime) || this.#installs.get(runtime.id)?.running) return;
    this.#cancelled.delete(runtime.id);
    this.#set(runtime.id, true, '正在准备…');
    try {
      await refreshShellPath();
      const directories = searchPath();
      let problem = await this.#run(runtime.id, await installStep(runtime, directories));
      const stopped = () => this.#cancelled.has(runtime.id);
      if (problem && !stopped() && /EACCES|EPERM/.test(problem) && process.platform !== 'win32') {
        // Node 装在系统目录里时没有写权限。不用管理员密码，改装到用户自己的目录。
        const own = join(homedir(), '.local');
        // npm 不会自己建这个目录。
        await mkdir(join(own, 'lib', 'node_modules'), { recursive: true });
        const step = await installStep(runtime, directories, own);
        problem = await this.#run(runtime.id, step);
      }
      if (stopped()) return this.#clear(runtime.id);
      if (problem) return this.#set(runtime.id, false, `没有装好：${problem}`);
      await refreshShellPath();
      if (await locate(runtime)) return this.#clear(runtime.id);
      this.#set(runtime.id, false, `安装程序运行完了，但没找到 ${runtime.command} 命令`);
    } catch (error) {
      if (this.#cancelled.has(runtime.id)) return this.#clear(runtime.id);
      this.#set(runtime.id, false, error instanceof Error ? error.message : String(error));
    }
  }

  cancel(id: unknown): void {
    if (typeof id !== 'string' || !this.#installs.get(id)?.running) return;
    this.#cancelled.add(id);
    const child = this.#children.get(id);
    if (child) void stopTree(child);
  }

  stopAll(): void {
    for (const id of this.#children.keys()) this.cancel(id);
  }

  /** 返回没有成功的原因，成功时是空的。 */
  #run(id: string, { file, args }: Step): Promise<string> {
    if (this.#cancelled.has(id)) return Promise.resolve('已停下');
    return new Promise((resolve, reject) => {
      const child = spawn(file, args, {
        cwd: homedir(),
        env: { ...process.env, PATH: searchPath().join(delimiter), NO_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      });
      this.#children.set(id, child);
      const lines: string[] = [];
      const read = (chunk: string) => {
        const found = stripVTControlCharacters(chunk)
          .split(/[\r\n]+/)
          .map((line) => line.trim())
          .filter(Boolean);
        lines.push(...found);
        lines.splice(0, lines.length - KEPT_LINES);
        const last = found.at(-1);
        if (last && !this.#cancelled.has(id)) this.#set(id, true, last.slice(0, MESSAGE_LENGTH));
      };
      child.stdout.setEncoding('utf8').on('data', read);
      child.stderr.setEncoding('utf8').on('data', read);
      child.once('error', (error) => {
        this.#children.delete(id);
        reject(error);
      });
      const finish = (code: number | null) => {
        this.#children.delete(id);
        resolve(code === 0 ? '' : failure(lines));
      };
      child.once('close', finish);
      // 安装程序可能留下后台任务，输出一直不关闭，不用等它们。
      child.once('exit', (code) => setTimeout(() => finish(code), 1000));
    });
  }

  #set(id: string, running: boolean, message: string): void {
    this.#installs.set(id, { id, running, message });
    this.changed(this.list);
  }

  #clear(id: string): void {
    this.#installs.delete(id);
    this.changed(this.list);
  }
}
