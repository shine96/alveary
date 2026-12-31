import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readText } from '../../providers/http';
import type { TeamTool } from '../driver';
import { asObject, type Json } from './connection';

const MAX_REQUEST = 1024 * 1024;
/** 派出的工作可能要做很久，一直没有数据时代理会以为断线。 */
const PING_MS = 10_000;

export interface TeamServer {
  name: string;
  url: string;
  token: string;
  close(): void;
}

/** 把协作工具做成只有这一轮能用的本机 MCP 服务。 */
export async function startTeamServer(
  tools: TeamTool[],
  id = randomBytes(4).toString('hex'),
): Promise<TeamServer> {
  const token = randomBytes(24).toString('base64url');
  const name = `alveary_${id}`;
  const expected = Buffer.from(`Bearer ${token}`);

  async function answer(method: string, params: Json): Promise<Json> {
    switch (method) {
      case 'initialize':
        return {
          protocolVersion:
            typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name, version: '1' },
        };
      case 'ping':
        return {};
      case 'tools/list':
        return {
          tools: tools.map(({ name, description, input }) => ({
            name,
            description,
            inputSchema: {
              type: 'object',
              properties: Object.fromEntries(
                Object.entries(input).map(([key, text]) => [
                  key,
                  { type: 'string', description: text },
                ]),
              ),
              required: Object.keys(input),
            },
            // 协作工具只在应用内部起作用。
            annotations: { readOnlyHint: true },
          })),
        };
      case 'tools/call': {
        const tool = tools.find((candidate) => candidate.name === params.name);
        if (!tool) return { isError: true, content: [{ type: 'text', text: '没有这个工具' }] };
        try {
          const text = await tool.run(asObject(params.arguments));
          return { content: [{ type: 'text', text }] };
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          return { isError: true, content: [{ type: 'text', text }] };
        }
      }
      default:
        throw new Error('Method not found');
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const given = Buffer.from(request.headers.authorization ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      response.writeHead(401).end();
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405).end();
      return;
    }
    let message: Json;
    try {
      message = asObject(JSON.parse(await readText(request, MAX_REQUEST)));
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (message.id === undefined || typeof message.method !== 'string') {
      response.writeHead(202).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    response.write(': ok\n\n');
    const ping = setInterval(() => response.write(': ping\n\n'), PING_MS);
    const reply = await answer(message.method, asObject(message.params)).then(
      (result) => ({ result }),
      (error: Error) => ({ error: { code: -32601, message: error.message } }),
    );
    clearInterval(ping);
    const body = JSON.stringify({ jsonrpc: '2.0', id: message.id, ...reply });
    response.end(`event: message\ndata: ${body}\n\n`);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    name,
    token,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
