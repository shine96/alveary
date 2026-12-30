import { type Endpoint, type Protocol, VENDORS } from '@shared/providers';
import { type Incoming, isLoopback, readText, type Send } from './http';

/** 请求一个供应商需要的全部信息。含密钥，只在主进程里用。 */
export interface Connection {
  /** 供应商的 id。 */
  id: string;
  vendor: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  modelsUrl: string;
  key: string;
}

export function endpointOf(vendorId: string, endpointId: string): Endpoint | undefined {
  const vendor = VENDORS.find((candidate) => candidate.id === vendorId);
  return vendor?.endpoints.find((candidate) => candidate.id === endpointId);
}

export const modelsUrlOf = (protocol: Protocol, baseUrl: string): string =>
  `${baseUrl}${protocol === 'anthropic' ? '/v1' : ''}/models`;

/** 返回整理过的地址，或不能用的原因。 */
export function checkBaseUrl(input: string): { url: string } | { problem: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { problem: '接口地址不完整，要以 http:// 或 https:// 开头' };
  }
  if (url.username || url.password || url.search || url.hash) {
    return { problem: '接口地址里不能带账号、参数或 #' };
  }
  const local = isLoopback(url) || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    return { problem: '只有本机和局域网地址能用 http，其他地址要用 https，否则密钥会明文传输' };
  }
  return { url: url.href.replace(/\/+$/, '') };
}

export function authHeaders({ vendor, protocol, key }: Connection): Record<string, string> {
  // magpie、Ollama 这类本机服务不检查密钥，但有的要求带上这个头。
  if (!key) return { authorization: 'Bearer none' };
  if (protocol !== 'anthropic') return { authorization: `Bearer ${key}` };
  // Anthropic 收到两个会拒绝。兼容接口有的认前者，有的认后者。
  if (vendor === 'anthropic') return { 'x-api-key': key };
  return { 'x-api-key': key, authorization: `Bearer ${key}` };
}

/** 从各家的错误格式里取出说明。 */
export function upstreamMessage(text: string): string {
  try {
    const body = JSON.parse(text) as unknown;
    const first = (Array.isArray(body) ? body[0] : body) as Record<string, unknown> | null;
    const error = first?.error;
    const message =
      typeof error === 'string'
        ? error
        : ((error as { message?: unknown } | undefined)?.message ?? first?.message);
    if (typeof message === 'string' && message) return message.slice(0, 1000);
  } catch {
    // 不是 JSON，可能是网关返回的网页。
  }
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

export function describeFailure(connection: Connection, status: number, text: string): string {
  let message = upstreamMessage(text);
  // 有的厂商会在错误里复述密钥。
  if (connection.key) message = message.replaceAll(connection.key, '***');
  const { name } = connection;
  if (isRejectedKey(status, message)) {
    return `${name} 不接受这个密钥，请到“设置 → 模型”检查。${message}`;
  }
  return `${name} 返回错误 ${status}${message ? `：${message}` : ''}`;
}

export const isRejectedKey = (status: number, message: string): boolean =>
  status === 401 || status === 403 || (status === 400 && /api.?key/i.test(message));

/** 读取这个密钥能用的模型。失败时抛出能给用户看的 Error。 */
export async function fetchModels(connection: Connection, send: Send): Promise<string[]> {
  let response: Incoming;
  let text: string;
  try {
    response = await send(connection.modelsUrl, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        ...authHeaders(connection),
        ...(connection.protocol === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    text = await readText(response.body, 16 * 1024 * 1024);
  } catch (error) {
    console.error('Failed to list models', error);
    throw new Error(`连不上 ${connection.name}，请检查网络和接口地址`);
  }
  if (response.status !== 200) {
    throw new Error(describeFailure(connection, response.status, text));
  }
  let data: unknown;
  try {
    data = (JSON.parse(text) as { data?: unknown } | null)?.data;
  } catch {
    data = undefined;
  }
  if (!Array.isArray(data)) {
    const message = upstreamMessage(text);
    throw new Error(`${connection.name} 没有返回模型列表${message ? `：${message}` : ''}`);
  }
  const ids = data.flatMap((entry: { id?: unknown } | null) =>
    typeof entry?.id === 'string' && entry.id.length <= 200
      ? [entry.id.replace(/^models\//, '')]
      : [],
  );
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}
