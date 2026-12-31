import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { encodeJsonl, JsonlDecoder } from '../jsonl';

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export type Json = Record<string, unknown>;

export const asObject = (value: unknown): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};

interface Handlers {
  /** 代理发来的请求。返回值作为结果，抛出 RpcError 作为错误。 */
  request(method: string, params: Json): Promise<unknown>;
  notification(method: string, params: Json): void;
}

/** 和代理子进程之间的 JSON-RPC，每行一条消息。 */
export class AcpConnection {
  readonly #waiting = new Map<number, { resolve(value: Json): void; reject(error: Error): void }>();
  #nextId = 1;
  #closed: Error | undefined;

  constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly handlers: Handlers,
  ) {
    // 有的代理会往 stdout 打印提示，不是 JSON 的行跳过。
    const decoder = new JsonlDecoder(() => undefined);
    child.stdout.on('data', (chunk: Buffer) => {
      for (const message of decoder.push(chunk)) this.#receive(asObject(message));
    });
    // 不读的话，管道写满后代理会卡住。
    child.stderr.resume();
    child.stdin.on('error', () => undefined);
    child.once('error', (error) => this.#close(new Error(`启动不了：${error.message}`)));
    child.once('close', (code) => this.#close(new Error(`意外退出（代码 ${code ?? '未知'}）`)));
  }

  request(method: string, params: Json): Promise<Json> {
    if (this.#closed) return Promise.reject(this.#closed);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#send({ id, method, params });
    });
  }

  notify(method: string, params: Json): void {
    this.#send({ method, params });
  }

  #send(message: Json): void {
    if (!this.#closed) this.child.stdin.write(encodeJsonl({ jsonrpc: '2.0', ...message }));
  }

  #close(error: Error): void {
    this.#closed ??= error;
    for (const { reject } of this.#waiting.values()) reject(this.#closed);
    this.#waiting.clear();
  }

  #receive(message: Json): void {
    const { id, method } = message;
    if (typeof method === 'string') {
      if (id === undefined) this.handlers.notification(method, asObject(message.params));
      else void this.#answer(id, method, asObject(message.params));
      return;
    }
    const waiting = typeof id === 'number' ? this.#waiting.get(id) : undefined;
    if (!waiting) return;
    this.#waiting.delete(id as number);
    if (message.error === undefined) {
      waiting.resolve(asObject(message.result));
      return;
    }
    const { code, message: text, data } = asObject(message.error);
    // “Internal error”什么也没说明，具体原因在 details 里。
    const { details } = asObject(data);
    const reason = typeof details === 'string' && details ? details : text;
    waiting.reject(
      new RpcError(
        typeof code === 'number' ? code : 0,
        typeof reason === 'string' ? reason.slice(0, 500) : '未知错误',
      ),
    );
  }

  async #answer(id: unknown, method: string, params: Json): Promise<void> {
    try {
      this.#send({ id, result: (await this.handlers.request(method, params)) ?? {} });
    } catch (error) {
      const code = error instanceof RpcError ? error.code : -32603;
      this.#send({ id, error: { code, message: error instanceof Error ? error.message : '' } });
    }
  }
}
