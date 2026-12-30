import { randomUUID } from 'node:crypto';
import { readFile, rename } from 'node:fs/promises';
import {
  CUSTOM_VENDOR,
  MAGPIE,
  type Provider,
  parseModelRef,
  type SaveProviderResult,
  VENDORS,
} from '@shared/providers';
import { z } from 'zod';
import { writeJson } from '../json-file';
import { type Connection, checkBaseUrl, endpointOf, modelsUrlOf } from './connection';

/** 系统提供的加密，密文只有这台电脑上的这个用户能解开。 */
export interface Cipher {
  isAvailable(): boolean;
  encrypt(text: string): string;
  decrypt(secret: string): string;
}

const profile = {
  vendor: z.string().max(40),
  endpoint: z.string().max(40),
  name: z.string().trim().max(40),
  protocol: z.enum(['anthropic', 'responses', 'chat']),
  baseUrl: z.string().max(500),
  models: z.array(z.string().trim().min(1).max(200)).max(1000),
};
const record = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  ...profile,
  /** 加密后的密钥。 */
  secret: z.string().optional(),
});
const file = z.object({ version: z.literal(1), providers: z.array(record) });
const draft = z.object({
  id: z.string().max(40).optional(),
  ...profile,
  key: z.string().trim().max(2000).optional(),
});

type StoredProvider = z.infer<typeof record>;

/** 可以直接给用户看的失败原因。 */
class ProviderError extends Error {}

export class ProviderStore {
  #records: StoredProvider[] = [];
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly path: string,
    private readonly cipher: Cipher,
  ) {}

  get list(): Provider[] {
    return this.#records.map(({ secret, ...rest }) => ({ ...rest, hasKey: secret !== undefined }));
  }

  /** `usedModels` 是已有 Bot 设置的模型，用来迁移旧版本的 magpie 模型。 */
  async load(usedModels: string[]): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const models = usedModels.flatMap((ref) => {
        const parsed = parseModelRef(ref);
        return parsed?.providerId === MAGPIE.id ? [parsed.model] : [];
      });
      if (models.length > 0) {
        this.#records = [
          {
            id: MAGPIE.id,
            vendor: CUSTOM_VENDOR,
            endpoint: '',
            name: MAGPIE.name,
            protocol: 'anthropic',
            baseUrl: MAGPIE.baseUrl,
            models: [...new Set(models)],
          },
        ];
      }
      return;
    }
    try {
      this.#records = file.parse(JSON.parse(text)).providers;
    } catch {
      // 里面有加密的密钥，不能覆盖掉。
      await rename(this.path, `${this.path}.corrupt-${Date.now()}`);
    }
  }

  save(input: unknown): Promise<SaveProviderResult> {
    return this.#change(() => {
      const parsed = draft.safeParse(input);
      if (!parsed.success) throw new ProviderError('填写的内容太长或格式不对，请检查后重试');
      const { key, id, ...values } = parsed.data;
      const { existing, baseUrl, name, protocol } = this.#check(parsed.data);
      if (values.models.length === 0) throw new ProviderError('至少选择一个模型');
      if (values.vendor !== CUSTOM_VENDOR && !key && !existing?.secret) {
        throw new ProviderError('先填写密钥');
      }
      if (key && !this.cipher.isAvailable()) {
        throw new ProviderError('这台电脑不能加密保存密钥，所以没有保存');
      }
      const secret = key ? this.cipher.encrypt(key) : existing?.secret;
      const next: StoredProvider = {
        ...values,
        id: existing?.id ?? this.#newId({ vendor: values.vendor, baseUrl }),
        baseUrl,
        name,
        protocol,
        models: [...new Set(values.models)],
        ...(secret ? { secret } : {}),
      };
      return existing
        ? this.#records.map((candidate) => (candidate === existing ? next : candidate))
        : [...this.#records, next];
    });
  }

  remove(id: unknown): Promise<SaveProviderResult> {
    return this.#change(() => this.#records.filter((candidate) => candidate.id !== id));
  }

  /** 按还没保存的内容连接，用来读取模型列表。 */
  connectDraft(input: unknown): Connection {
    const parsed = draft.safeParse(input);
    if (!parsed.success) throw new Error('填写的内容太长或格式不对，请检查后重试');
    const { existing, baseUrl, name, protocol } = this.#check(parsed.data);
    const key = parsed.data.key || (existing ? this.#keyOf(existing) : '');
    const { vendor, endpoint } = parsed.data;
    if (vendor !== CUSTOM_VENDOR && !key) throw new Error('先填写密钥');
    const modelsUrl = endpointOf(vendor, endpoint)?.modelsUrl ?? modelsUrlOf(protocol, baseUrl);
    return { id: existing?.id ?? '', vendor, name, protocol, baseUrl, modelsUrl, key };
  }

  /** 找不到时返回 `null`。密钥解不开时抛出能给用户看的 Error。 */
  connect(id: string): Connection | null {
    const found = this.#records.find((candidate) => candidate.id === id);
    if (!found) return null;
    const endpoint = endpointOf(found.vendor, found.endpoint);
    const baseUrl = endpoint?.baseUrl ?? found.baseUrl;
    return {
      id,
      vendor: found.vendor,
      name: found.name,
      protocol: found.protocol,
      baseUrl,
      modelsUrl: endpoint?.modelsUrl ?? modelsUrlOf(found.protocol, baseUrl),
      key: this.#keyOf(found),
    };
  }

  #check(input: z.infer<typeof draft>) {
    const existing = input.id ? this.#records.find((one) => one.id === input.id) : undefined;
    if (input.id && !existing) throw new ProviderError('这个供应商已经被删除');
    if (existing && existing.vendor !== input.vendor) throw new ProviderError('不能更换厂商');
    if (input.vendor !== CUSTOM_VENDOR) {
      // 地址以内建的为准，不用界面传来的。
      const vendor = VENDORS.find((candidate) => candidate.id === input.vendor);
      const endpoint = endpointOf(input.vendor, input.endpoint);
      if (!vendor || !endpoint) throw new ProviderError('找不到这个厂商');
      if (existing && existing.endpoint !== input.endpoint && !input.key) {
        throw new ProviderError('不同地区的密钥不通用，请重新填写密钥');
      }
      const { name, protocol } = vendor;
      return { existing, name, protocol, baseUrl: endpoint.baseUrl };
    }
    if (!input.name) throw new ProviderError('先填写名称');
    const checked = checkBaseUrl(input.baseUrl);
    if ('problem' in checked) throw new ProviderError(checked.problem);
    const moved = existing && new URL(existing.baseUrl).origin !== new URL(checked.url).origin;
    if (moved && existing.secret && !input.key) {
      // 否则改个地址就能把已保存的密钥发到别处。
      throw new ProviderError('接口地址变了，请重新填写密钥');
    }
    return { existing, name: input.name, protocol: input.protocol, baseUrl: checked.url };
  }

  #keyOf({ secret, name }: StoredProvider): string {
    if (!secret) return '';
    try {
      return this.cipher.decrypt(secret);
    } catch {
      throw new ProviderError(`读不出 ${name} 的密钥，请到“设置 → 模型”重新填写`);
    }
  }

  #newId({ vendor, baseUrl }: { vendor: string; baseUrl: string }): string {
    if (vendor === CUSTOM_VENDOR && baseUrl === MAGPIE.baseUrl) {
      // 旧的模型 ID 按这个固定的 id 找 magpie。
      const used = this.#records.some((candidate) => candidate.id === MAGPIE.id);
      if (!used) return MAGPIE.id;
    }
    const taken = this.#records.some((candidate) => candidate.id === vendor);
    return taken || vendor === CUSTOM_VENDOR ? randomUUID().slice(0, 8) : vendor;
  }

  #change(update: () => StoredProvider[]): Promise<SaveProviderResult> {
    const next = this.#queue.then(async (): Promise<SaveProviderResult> => {
      try {
        const providers = update();
        await writeJson(this.path, { version: 1, providers });
        this.#records = providers;
        return { ok: true, providers: this.list };
      } catch (error) {
        if (error instanceof ProviderError) return { ok: false, message: error.message };
        console.error('Failed to save providers', error instanceof Error ? error.message : '');
        return { ok: false, message: '没能保存，请检查磁盘空间和权限' };
      }
    });
    this.#queue = next;
    return next;
  }
}
