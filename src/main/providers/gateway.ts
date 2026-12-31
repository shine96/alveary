import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { parseModelRef } from '@shared/providers';
import type { Effort } from '@shared/session';
import type { Gateway } from '../agents/driver';
import { fromChatRequest, toChatChunks, toChatCompletion } from './chat-inbound';
import { authHeaders, type Connection, describeFailure, isRejectedKey } from './connection';
import {
  dropConvertedThinking,
  ReplayMemory,
  readChat,
  readEvents,
  readResponses,
  type Target,
  toChatRequest,
  toMessage,
  toMessageEvents,
  toResponsesRequest,
} from './convert';
import { type Incoming, readText, type Send } from './http';

interface Route {
  connection: Connection;
  model: string;
  effort?: Effort;
}

export interface OpenRoute {
  model: string;
  gateway: Gateway;
  close(): void;
}

const MAX_REQUEST = 64 * 1024 * 1024;
const MAX_ERROR = 1024 * 1024;
/** 思考时上游可能很久没有输出，Claude Code 会以为断线了。 */
const PING_MS = 10_000;
const CONTEXT_ERROR =
  /context.?(length|window)|maximum context|too many tokens|input token count|prompt is too long/i;

/**
 * 只监听本机的转发服务。代理进程拿到的是一次性令牌，真实密钥留在这里，
 * Bot 就算读出自己的环境变量也拿不到。
 */
export class ModelGateway {
  readonly #routes = new Map<string, Route>();
  readonly #memory = new ReplayMemory();
  /** 不接受某个参数的模型，记下来免得每次都先失败一回。 */
  readonly #refused = new Map<string, Set<string>>();
  #server: Promise<Server> | undefined;

  constructor(
    private readonly connect: (providerId: string) => Connection | null,
    private readonly send: Send,
    private readonly pingMs = PING_MS,
  ) {}

  /** `ref` 用的是 Claude Code 自己的账号时返回 `null`。用完必须 `close`，令牌随即失效。 */
  async open(ref: string, effort?: Effort): Promise<OpenRoute | null> {
    const parsed = parseModelRef(ref);
    if (!parsed) return null;
    const connection = this.connect(parsed.providerId);
    if (!connection) throw new Error(`${parsed.model} 的供应商已经删除，请重新选择模型`);
    this.#server ??= this.#listen();
    const { port } = (await this.#server).address() as AddressInfo;
    const token = randomBytes(24).toString('base64url');
    this.#routes.set(token, { connection, model: parsed.model, ...(effort ? { effort } : {}) });
    return {
      model: parsed.model,
      gateway: {
        url: `http://127.0.0.1:${port}`,
        token,
        official: connection.vendor === 'anthropic',
      },
      close: () => void this.#routes.delete(token),
    };
  }

  async stop(): Promise<void> {
    const server = await this.#server;
    this.#server = undefined;
    server?.closeAllConnections();
    server?.close();
  }

  #listen(): Promise<Server> {
    return new Promise((resolve, reject) => {
      const server = createServer((request, response) => {
        this.#handle(request, response).catch((error) => {
          console.error('Gateway request failed', error instanceof Error ? error.message : error);
          fail(response, 502, 'api_error', '转发模型请求时出错');
        });
      });
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    // Claude Code 用 Authorization，其他代理按 Anthropic 接口的惯例用 x-api-key。
    const token =
      /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1] ??
      String(request.headers['x-api-key'] ?? '');
    const route = token ? this.#routes.get(token) : undefined;
    if (!route) return fail(response, 401, 'authentication_error', 'Invalid token');
    const url = new URL(request.url ?? '/', 'http://localhost');
    const { protocol } = route.connection;
    const isMessages = url.pathname === '/v1/messages';
    // Hermes 只会用 OpenAI 的格式。
    const isChat = url.pathname === '/v1/chat/completions';
    const isCount = url.pathname === '/v1/messages/count_tokens' && protocol === 'anthropic';
    if (request.method !== 'POST' || !(isMessages || isCount || isChat)) {
      return fail(response, 404, 'not_found_error', 'Not found');
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(await readText(request, MAX_REQUEST));
    } catch {
      return fail(response, 400, 'invalid_request_error', 'Invalid request body');
    }
    const abort = new AbortController();
    response.on('close', () => abort.abort());
    if (isChat) {
      await this.#chat(route, body, response, abort.signal);
    } else if (protocol === 'anthropic') {
      await this.#forward(route, url, request, body, response, abort.signal);
    } else {
      await this.#convert(route, body, response, abort.signal);
    }
  }

  /** 接口格式相同，除了换模型名和密钥，其余原样转发。 */
  async #forward(
    { connection, model }: Route,
    url: URL,
    request: IncomingMessage,
    body: Record<string, unknown>,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<void> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...authHeaders(connection),
    };
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value !== 'string') continue;
      if (name.startsWith('anthropic-') || name === 'accept' || name === 'user-agent') {
        headers[name] = value;
      }
    }
    const upstream = await this.#request(
      connection,
      `${connection.baseUrl}${url.pathname}${url.search}`,
      headers,
      { ...dropConvertedThinking(body), model },
      response,
      signal,
    );
    if (!upstream) return;
    if (upstream.status >= 400) return failUpstream(connection, upstream, response);
    const forwarded: Record<string, string> = {};
    for (const name of ['content-type', 'request-id']) {
      const value = upstream.header(name);
      if (value) forwarded[name] = value;
    }
    response.writeHead(upstream.status, forwarded);
    try {
      for await (const chunk of upstream.body) await write(response, chunk);
    } catch (error) {
      // 直接断开，Claude Code 会当作连接中断并重试。
      if (!signal.aborted) console.error('Upstream connection broke', error);
      response.destroy();
      return;
    }
    response.end();
  }

  /** 代理用 OpenAI 的格式请求。先换成 Messages 格式，回复再换回去。 */
  async #chat(
    route: Route,
    body: Record<string, unknown>,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<void> {
    const { connection, model } = route;
    const scope = `${connection.id}:${model}`;
    const request = fromChatRequest(body, scope, this.#memory);
    const events =
      connection.protocol === 'anthropic'
        ? await this.#messages(connection, { ...request, model }, response, signal)
        : await this.#converted(route, request, response, signal);
    if (!events) return;
    const chunks = toChatChunks(events, model, scope, this.#memory);
    if (!body.stream) {
      try {
        const completion = await toChatCompletion(chunks);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(completion));
      } catch (error) {
        fail(response, 502, 'api_error', `${connection.name}：${reason(error)}`);
      }
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const ping = setInterval(() => void write(response, ': ping\n\n'), this.pingMs);
    try {
      for await (const chunk of chunks) await write(response, `data: ${JSON.stringify(chunk)}\n\n`);
      await write(response, 'data: [DONE]\n\n');
    } catch (error) {
      if (!signal.aborted) {
        const failure = { error: { message: `${connection.name}：${reason(error)}` } };
        await write(response, `data: ${JSON.stringify(failure)}\n\n`);
      }
    } finally {
      clearInterval(ping);
    }
    response.end();
  }

  /** 直接请求 Messages 接口，返回流式事件。失败时已经回复过，返回 `null`。 */
  async #messages(
    connection: Connection,
    body: Record<string, unknown>,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<AsyncIterable<Record<string, unknown>> | null> {
    const headers = {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'anthropic-version': '2023-06-01',
      ...authHeaders(connection),
    };
    const url = `${connection.baseUrl}/v1/messages`;
    const upstream = await this.#request(connection, url, headers, body, response, signal);
    if (!upstream) return null;
    if (upstream.status < 400) return readEvents(upstream.body);
    await failUpstream(connection, upstream, response);
    return null;
  }

  /** 换成厂商的格式请求，回复换成 Messages 的流式事件。失败时已经回复过，返回 `null`。 */
  async #converted(
    { connection, model, effort }: Route,
    body: Record<string, unknown>,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<AsyncIterable<Record<string, unknown> & { type: string }> | null> {
    const target: Target = {
      vendor: connection.vendor,
      model,
      scope: `${connection.id}:${model}`,
      memory: this.#memory,
      ...(effort ? { effort } : {}),
    };
    const chat = connection.protocol === 'chat';
    const url = `${connection.baseUrl}${chat ? '/chat/completions' : '/responses'}`;
    const headers = {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      ...authHeaders(connection),
    };
    const converted = chat ? toChatRequest(body, target) : toResponsesRequest(body, target);
    const refused = this.#refused.get(target.scope) ?? new Set<string>();
    this.#refused.set(target.scope, refused);
    let upstream: Incoming | null;
    while (true) {
      const sent = withoutRefused(converted, refused);
      upstream = await this.#request(connection, url, headers, sent, response, signal);
      if (!upstream) return null;
      if (upstream.status !== 400 || chat) break;
      const text = await readText(upstream.body, MAX_ERROR);
      // 不会思考的模型两样都不接受，没有验证过的 OpenAI 组织不能要思考摘要。
      const problem = /encrypted/i.test(text)
        ? 'include'
        : /summary|reasoning/i.test(text)
          ? 'summary'
          : '';
      if (!problem || refused.has(problem)) {
        failWith(connection, 400, text, response);
        return null;
      }
      refused.add(problem);
    }
    if (upstream.status >= 400) {
      await failUpstream(connection, upstream, response);
      return null;
    }

    const events = readEvents(upstream.body);
    const parts = chat ? readChat(events, target) : readResponses(events, target);
    return toMessageEvents(parts, model);
  }

  async #convert(
    route: Route,
    body: Record<string, unknown>,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<void> {
    const { connection } = route;
    const messages = await this.#converted(route, body, response, signal);
    if (!messages) return;
    if (!body.stream) {
      try {
        const message = await toMessage(messages);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(message));
      } catch (error) {
        fail(response, 502, 'api_error', `${connection.name}：${reason(error)}`);
      }
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const emit = (event: { type: string }) =>
      write(response, `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    const ping = setInterval(() => void emit({ type: 'ping' }), this.pingMs);
    try {
      for await (const event of messages) await emit(event);
    } catch (error) {
      if (!signal.aborted) {
        const message = `${connection.name}：${reason(error)}`;
        const failure = { type: 'error', error: { type: 'api_error', message } };
        await emit(failure);
      }
    } finally {
      clearInterval(ping);
    }
    response.end();
  }

  async #request(
    connection: Connection,
    url: string,
    headers: Record<string, string>,
    body: unknown,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<Incoming | null> {
    try {
      return await this.send(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    } catch (error) {
      if (!signal.aborted) {
        console.error('Failed to reach the provider', reason(error));
        fail(response, 502, 'api_error', `连不上 ${connection.name}，请检查网络和接口地址`);
      }
      return null;
    }
  }
}

/** 去掉这个模型不接受的参数。 */
function withoutRefused(
  { include, reasoning, ...body }: Record<string, unknown>,
  refused: Set<string>,
): Record<string, unknown> {
  const { summary, ...rest } = (reasoning ?? {}) as Record<string, unknown>;
  const kept = { ...rest, ...(summary && !refused.has('summary') ? { summary } : {}) };
  return {
    ...body,
    ...(include && !refused.has('include') ? { include } : {}),
    ...(Object.keys(kept).length > 0 ? { reasoning: kept } : {}),
  };
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** 写不动时等一等，避免把整个回复堆在内存里。 */
function write(response: ServerResponse, chunk: string | Uint8Array): Promise<void> {
  if (response.destroyed || response.write(chunk)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      response.off('drain', done);
      response.off('close', done);
      resolve();
    };
    response.on('drain', done);
    response.on('close', done);
  });
}

function fail(
  response: ServerResponse,
  status: number,
  type: string,
  message: string,
  headers: Record<string, string> = {},
): void {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify({ type: 'error', error: { type, message } }));
}

async function failUpstream(
  connection: Connection,
  upstream: Incoming,
  response: ServerResponse,
): Promise<void> {
  const text = await readText(upstream.body, MAX_ERROR).catch(() => '');
  const headers: Record<string, string> = {};
  for (const name of ['retry-after', 'x-should-retry']) {
    const value = upstream.header(name);
    if (value) headers[name] = value;
  }
  failWith(connection, upstream.status, text, response, headers);
}

function failWith(
  connection: Connection,
  status: number,
  text: string,
  response: ServerResponse,
  headers: Record<string, string> = {},
): void {
  const message = describeFailure(connection, status, text);
  if (isRejectedKey(status, text)) {
    // 401 会让 Claude Code 提示用户登录，和实际要做的事不符。
    fail(response, 400, 'invalid_request_error', message, headers);
  } else if (CONTEXT_ERROR.test(text)) {
    // Claude Code 看到这句话会自动压缩对话再试。
    fail(response, 400, 'invalid_request_error', `prompt is too long: ${message}`, headers);
  } else {
    fail(response, status, status === 429 ? 'rate_limit_error' : 'api_error', message, headers);
  }
}
