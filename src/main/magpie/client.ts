import { get } from 'node:http';
import { MAGPIE_URL, type MagpieModel, type MagpieStatus } from '@shared/magpie';

const TIMEOUT_MS = 2_000;
const MAX_BYTES = 16 * 1024 * 1024;

/**
 * 用 node:http 而不是 fetch：Node 的 fetch 会带上 Sec-Fetch-* 头，
 * magpie 的管理接口把带这些头的请求当作网页并拒绝。
 */
function getJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = get(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`HTTP ${response.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) request.destroy(new Error('Response too large'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('Invalid JSON'));
        }
      });
    });
    request.on('error', reject);
  });
}

export function parseModels(body: unknown): MagpieModel[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new Error('Unexpected /v1/models response');
  return data.flatMap((entry: { id?: unknown; owned_by?: unknown } | null) =>
    typeof entry?.id === 'string'
      ? [
          {
            id: entry.id,
            provider:
              typeof entry.owned_by === 'string' ? entry.owned_by : (entry.id.split('/')[0] ?? ''),
          },
        ]
      : [],
  );
}

export async function getMagpieStatus(url = MAGPIE_URL): Promise<MagpieStatus> {
  try {
    const all = parseModels(await getJson(`${url}/v1/models`));
    const isGroup = (model: MagpieModel) => model.id.startsWith('group/');
    return {
      state: 'online',
      url,
      groups: all.filter(isGroup),
      models: all.filter((model) => !isGroup(model)),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') return { state: 'offline', url };
    return { state: 'error', url, message: error instanceof Error ? error.message : String(error) };
  }
}
