import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Connection, fetchModels } from './connection';
import { ModelGateway, type OpenRoute } from './gateway';
import { createSend } from './http';

interface Seen {
  url: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

describe('ModelGateway', () => {
  let upstream: Server;
  let connection: Connection;
  let gateway: ModelGateway;
  let seen: Seen[];
  let reply: { status: number; body: string; headers?: Record<string, string> };

  beforeEach(async () => {
    seen = [];
    reply = { status: 200, body: '{}' };
    upstream = createServer((request, response) => {
      let text = '';
      request.on('data', (chunk) => {
        text += chunk;
      });
      request.on('end', () => {
        seen.push({
          url: request.url ?? '',
          headers: request.headers,
          body: text ? JSON.parse(text) : {},
        });
        response.writeHead(reply.status, reply.headers);
        response.end(reply.body);
      });
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    connection = {
      id: 'p',
      vendor: 'custom',
      name: 'Mock',
      protocol: 'anthropic',
      baseUrl,
      modelsUrl: `${baseUrl}/v1/models`,
      key: 'real-key',
    };
    gateway = new ModelGateway((id) => (id === 'p' ? connection : null), createSend(fetch));
  });
  afterEach(async () => {
    await gateway.stop();
    upstream.closeAllConnections();
    upstream.close();
  });

  const open = async () => (await gateway.open('p:real-model')) as OpenRoute;
  const post = (route: OpenRoute, body: object = {}, token = route.gateway.token) =>
    fetch(`${route.gateway.url}/v1/messages?beta=true`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'anthropic-beta': 'b' },
      body: JSON.stringify({ model: 'whatever', messages: [], ...body }),
    });

  it('swaps the token for the real key and pins the model', async () => {
    const route = await open();
    expect(JSON.stringify(route)).not.toContain('real-key');
    await post(route, { extra: 1 });
    expect(seen).toMatchObject([
      {
        url: '/v1/messages?beta=true',
        headers: { 'x-api-key': 'real-key', 'anthropic-beta': 'b' },
        body: { model: 'real-model', extra: 1 },
      },
    ]);
  });

  it('rejects unknown and expired tokens and other paths', async () => {
    const route = await open();
    expect((await post(route, {}, 'guess')).status).toBe(401);
    const other = await fetch(`${route.gateway.url}/v1/files`, {
      headers: { 'x-api-key': route.gateway.token },
    });
    expect(other.status).toBe(404);
    route.close();
    expect((await post(route)).status).toBe(401);
    expect(seen).toEqual([]);
  });

  it('explains a rejected key without repeating it', async () => {
    reply = { status: 401, body: '{"error":{"message":"bad key real-key"}}' };
    const response = await post(await open());
    expect(response.status).toBe(400);
    const text = await response.text();
    expect(text).toContain('Mock 不接受这个密钥');
    expect(text).not.toContain('real-key');
  });

  it('lets Claude Code compact when the context is too long', async () => {
    reply = { status: 400, body: '{"error":{"message":"maximum context length is 128000"}}' };
    expect(await (await post(await open())).text()).toContain('prompt is too long');
  });

  it('passes retry hints through', async () => {
    reply = { status: 429, body: 'slow down', headers: { 'retry-after': '7' } };
    const response = await post(await open());
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('7');
  });

  it('converts an OpenAI compatible stream', async () => {
    connection.protocol = 'chat';
    reply.body =
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n';
    const route = await open();
    const streamed = await (await post(route, { stream: true })).text();
    expect(streamed).toContain('"text_delta","text":"hi"');
    expect(streamed).toContain('event: message_stop');
    expect(await (await post(route)).json()).toMatchObject({ content: [{ text: 'hi' }] });
    expect(seen[0]).toMatchObject({
      url: '/chat/completions',
      headers: { authorization: 'Bearer real-key' },
      body: { model: 'real-model' },
    });
  });

  it('accepts OpenAI requests for both kinds of providers', async () => {
    const ask = async (body: object) =>
      fetch(`${(await open()).gateway.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${(await open()).gateway.token}` },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], ...body }),
      });
    reply.body = [
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'yo' } },
      { type: 'message_stop' },
    ]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`)
      .join('');
    expect(await (await ask({})).json()).toMatchObject({
      choices: [{ message: { content: 'yo' }, finish_reason: 'stop' }],
    });
    expect(seen[0]).toMatchObject({
      url: '/v1/messages',
      headers: { 'x-api-key': 'real-key', 'anthropic-version': '2023-06-01' },
      body: { model: 'real-model', messages: [{ role: 'user', content: [{ text: 'hi' }] }] },
    });
    expect(await (await ask({ stream: true })).text()).toMatch(/"content":"yo"[\s\S]*\[DONE\]/);

    connection.protocol = 'chat';
    reply.body =
      'data: {"choices":[{"delta":{"content":"hey"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n';
    expect(await (await ask({})).json()).toMatchObject({
      choices: [{ message: { content: 'hey' } }],
    });
    reply = { status: 401, body: 'bad real-key' };
    const refused = await ask({ stream: true });
    expect(refused.status).toBe(400);
    expect(await refused.text()).not.toContain('real-key');
  });

  it('reports a broken stream as an error event', async () => {
    connection.protocol = 'responses';
    reply.body = 'data: {"type":"response.output_text.delta","delta":"h"}\n\n';
    expect(await (await post(await open(), { stream: true })).text()).toContain('event: error');
  });

  it('drops what a model refuses, and remembers it', async () => {
    connection.protocol = 'responses';
    const done = 'data: {"type":"response.completed","response":{}}\n\n';
    reply = {
      get status() {
        const { include, reasoning } = (seen.at(-1)?.body ?? {}) as Record<string, unknown>;
        this.body = include
          ? '{"error":{"message":"Encrypted content is not supported"}}'
          : reasoning
            ? '{"error":{"message":"Unsupported parameter: reasoning.summary"}}'
            : done;
        return include || reasoning ? 400 : 200;
      },
      body: '',
    };
    const route = await open();
    expect((await post(route)).status).toBe(200);
    expect(seen).toHaveLength(3);
    expect(seen[0]?.body).toMatchObject({ reasoning: { summary: 'auto' } });
    expect((await post(route)).status).toBe(200);
    expect(seen).toHaveLength(4);
  });

  it('uses the own account of Claude Code without a provider', async () => {
    expect(await gateway.open('opus')).toBeNull();
    await expect(gateway.open('gone:model')).rejects.toThrow('已经删除');
  });

  it('lists models without browser headers', async () => {
    reply.body = '{"data":[{"id":"models/b"},{"id":"a"},null]}';
    expect(await fetchModels(connection, createSend(fetch))).toEqual(['a', 'b']);
    const names = Object.keys(seen[0]?.headers ?? {});
    expect(names.some((name) => name.startsWith('sec-') || name === 'origin')).toBe(false);
    reply = { status: 200, body: '{"code":401,"msg":"x","message":"no"}' };
    await expect(fetchModels(connection, createSend(fetch))).rejects.toThrow('没有返回模型列表');
  });
});
