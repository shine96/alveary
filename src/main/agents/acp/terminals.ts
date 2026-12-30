import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { killTree } from '../process';
import { asObject, type Json, RpcError } from './connection';

const DEFAULT_LIMIT = 1024 * 1024;
const MAX_LIMIT = 8 * 1024 * 1024;

interface Terminal {
  child: ChildProcess;
  output: Buffer;
  truncated: boolean;
  status?: { exitCode: number | null; signal: string | null };
  exited: Promise<void>;
}

export interface CommandLine {
  file: string;
  args: string[];
  /** 给用户看、并按规则判断的完整命令。 */
  text: string;
}

export function commandLine(params: Json): CommandLine {
  const { command } = params;
  if (typeof command !== 'string' || !command) throw new RpcError(-32602, '缺少命令');
  const args = Array.isArray(params.args) ? params.args.map(String) : [];
  if (args.length === 0) {
    // 没有参数时，有的代理传来的是一整行命令。
    return process.platform === 'win32'
      ? { file: 'powershell.exe', args: ['-NoProfile', '-Command', command], text: command }
      : { file: '/bin/sh', args: ['-c', command], text: command };
  }
  const [flag, script] = args;
  const isShell = /(^|[/\\])(ba|z|da|)sh(\.exe)?$/.test(command);
  const text =
    isShell && args.length === 2 && script && /^-l?c$/.test(flag ?? '')
      ? script
      : [command, ...args].join(' ');
  return { file: command, args, text };
}

/** 代理要运行的命令由我们启动，所以能在执行之前按规则判断。 */
export class Terminals {
  readonly #terminals = new Map<string, Terminal>();

  create({ file, args }: CommandLine, params: Json, cwd: string): string {
    const extra = Array.isArray(params.env) ? params.env.map(asObject) : [];
    const env = { ...process.env };
    for (const { name, value } of extra) env[String(name)] = String(value);
    const requested = Number(params.outputByteLimit ?? DEFAULT_LIMIT);
    const limit = Math.min(requested >= 0 ? requested : DEFAULT_LIMIT, MAX_LIMIT);
    const child = spawn(file, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      // 单独成组，停下时才能连同它启动的程序一起结束。
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    const exited = Promise.withResolvers<void>();
    const terminal: Terminal = {
      child,
      output: Buffer.alloc(0),
      truncated: false,
      exited: exited.promise,
    };
    const append = (chunk: Buffer) => {
      const joined = Buffer.concat([terminal.output, chunk]);
      let start = Math.max(0, joined.length - limit);
      if (start > 0) terminal.truncated = true;
      // 不从一个字符的中间切开。
      while (start > 0 && start < joined.length && ((joined[start] ?? 0) & 0xc0) === 0x80) {
        start += 1;
      }
      terminal.output = joined.subarray(start);
    };
    const finish = (exitCode: number | null, signal: string | null) => {
      terminal.status ??= { exitCode, signal };
      exited.resolve();
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.once('error', (error) => {
      append(Buffer.from(error.message));
      finish(127, null);
    });
    child.once('close', finish);
    const id = randomUUID();
    this.#terminals.set(id, terminal);
    return id;
  }

  async handle(method: string, params: Json): Promise<unknown> {
    const id = String(params.terminalId);
    const terminal = this.#terminals.get(id);
    if (!terminal) throw new RpcError(-32002, '找不到这个终端');
    switch (method) {
      case 'terminal/output':
        return {
          output: terminal.output.toString('utf8'),
          truncated: terminal.truncated,
          ...(terminal.status ? { exitStatus: terminal.status } : {}),
        };
      case 'terminal/wait_for_exit':
        await terminal.exited;
        return terminal.status;
      case 'terminal/kill':
        if (!terminal.status) killTree(terminal.child);
        return {};
      case 'terminal/release':
        if (!terminal.status) killTree(terminal.child);
        this.#terminals.delete(id);
        return {};
      default:
        throw new RpcError(-32601, 'Method not found');
    }
  }

  killAll(): void {
    for (const { child, status } of this.#terminals.values()) if (!status) killTree(child);
  }
}
