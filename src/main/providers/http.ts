import { request as httpRequest } from 'node:http';

export interface Outgoing {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}

export interface Incoming {
  status: number;
  header(name: string): string | undefined;
  body: AsyncIterable<Uint8Array>;
}

export type Send = (url: string, options: Outgoing) => Promise<Incoming>;

export const isLoopback = (url: URL): boolean =>
  ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);

/**
 * 本机的网关用 node:http：Chromium 和 Node 的 fetch 会带 Sec-Fetch-* 头，
 * magpie 会把这样的请求当成网页并拒绝。外网请求用 `fetchOut`，它走系统代理。
 */
export function createSend(fetchOut: typeof fetch): Send {
  return async (address, options) => {
    const url = new URL(address);
    if (isLoopback(url) && url.protocol === 'http:') return sendLocal(url, options);
    const { method, headers, body, signal } = options;
    const response = await fetchOut(address, {
      method,
      headers,
      signal,
      ...(body === undefined ? {} : { body }),
      // 跟着跳转会把密钥发给别的网站。
      redirect: 'error',
      credentials: 'omit',
    });
    return {
      status: response.status,
      header: (name) => response.headers.get(name) ?? undefined,
      body: response.body ?? empty(),
    };
  };
}

async function* empty(): AsyncGenerator<Uint8Array> {}

function sendLocal(url: URL, { method, headers, body, signal }: Outgoing): Promise<Incoming> {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(url, { method, headers, signal }, (response) =>
      resolve({
        status: response.statusCode ?? 502,
        header: (name) => {
          const value = response.headers[name];
          return Array.isArray(value) ? value.join(', ') : value;
        },
        body: response,
      }),
    );
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

export async function readText(body: AsyncIterable<Uint8Array>, limit: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > limit) throw new Error('Body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
