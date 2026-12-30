import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProviderDraft } from '@shared/providers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Cipher, ProviderStore } from './store';

const cipher: Cipher = {
  isAvailable: () => true,
  encrypt: (text) => Buffer.from(text).toString('base64'),
  decrypt: (secret) => Buffer.from(secret, 'base64').toString(),
};
const deepseek: ProviderDraft = {
  vendor: 'deepseek',
  endpoint: 'default',
  name: '',
  protocol: 'chat',
  baseUrl: 'https://evil.example',
  key: 'top-secret',
  models: ['m1', 'm1'],
};
const custom: ProviderDraft = {
  vendor: 'custom',
  endpoint: '',
  name: 'Local',
  protocol: 'chat',
  baseUrl: 'http://localhost:11434/v1/',
  models: ['m'],
};

describe('ProviderStore', () => {
  let folder: string;
  let path: string;
  let store: ProviderStore;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'alveary-'));
    path = join(folder, 'providers.json');
    store = new ProviderStore(path, cipher);
    await store.load([]);
  });
  afterEach(() => rm(folder, { recursive: true }));

  it('never exposes the key and never writes it in plain text', async () => {
    const result = await store.save(deepseek);
    expect(result).toMatchObject({ ok: true, providers: [{ id: 'deepseek', hasKey: true }] });
    expect(JSON.stringify([result, store.list])).not.toContain(cipher.encrypt('top-secret'));
    expect(JSON.stringify([result, store.list])).not.toContain('top-secret');
    expect(await readFile(path, 'utf8')).not.toContain('top-secret');

    const reopened = new ProviderStore(path, cipher);
    await reopened.load([]);
    expect(reopened.connect('deepseek')?.key).toBe('top-secret');
  });

  it('uses the built-in address of a vendor, not the one from the interface', async () => {
    await store.save(deepseek);
    expect(store.connect('deepseek')).toMatchObject({
      protocol: 'anthropic',
      baseUrl: 'https://api.deepseek.com/anthropic',
    });
    expect(store.list[0]).toMatchObject({ name: 'DeepSeek', models: ['m1'] });
  });

  it('keeps the saved key when only the models change', async () => {
    await store.save(deepseek);
    const { key: _, ...rest } = deepseek;
    expect(await store.save({ ...rest, id: 'deepseek', models: ['m2'] })).toMatchObject({
      ok: true,
    });
    expect(store.connect('deepseek')?.key).toBe('top-secret');
  });

  it('asks for the key again when the destination changes', async () => {
    await store.save({ ...custom, key: 'k' });
    const id = store.list[0]?.id ?? '';
    const moved = { ...custom, id, baseUrl: 'https://elsewhere.example' };
    expect(await store.save(moved)).toMatchObject({ ok: false });
    expect(() => store.connectDraft(moved)).toThrow('重新填写密钥');

    const qwen = { ...deepseek, vendor: 'qwen' };
    await store.save(qwen);
    const { key: _, ...rest } = qwen;
    expect(await store.save({ ...rest, id: 'qwen', endpoint: 'intl' })).toMatchObject({
      ok: false,
    });
  });

  it('refuses to save a key that cannot be encrypted', async () => {
    const plain = new ProviderStore(path, { ...cipher, isAvailable: () => false });
    expect(await plain.save(deepseek)).toMatchObject({ ok: false });
    expect(await plain.save(custom)).toMatchObject({ ok: true });
  });

  it('rejects unsafe addresses and incomplete input', async () => {
    for (const baseUrl of ['http://example.com', 'file:///etc', 'nope', 'https://a:b@c.example']) {
      expect(await store.save({ ...custom, baseUrl })).toMatchObject({ ok: false });
    }
    expect(await store.save({ ...custom, models: [] })).toMatchObject({ ok: false });
    const { key: _, ...withoutKey } = deepseek;
    expect(await store.save(withoutKey)).toMatchObject({ ok: false });
    expect(await store.save(null)).toMatchObject({ ok: false });
    expect(store.list).toEqual([]);
  });

  it('turns magpie models from older versions into a custom provider', async () => {
    await store.load(['', 'opus', 'deepseek/chat', 'deepseek/chat']);
    expect(store.list).toMatchObject([
      { id: 'magpie', vendor: 'custom', models: ['deepseek/chat'], hasKey: false },
    ]);
    await store.remove('magpie');
    await store.save({ ...custom, baseUrl: 'http://127.0.0.1:3425' });
    expect(store.list).toMatchObject([{ id: 'magpie' }]);
  });

  it('keeps an unreadable file instead of overwriting it', async () => {
    await writeFile(path, '{broken');
    await store.load([]);
    expect((await readdir(folder)).some((name) => name.includes('.corrupt-'))).toBe(true);
  });
});
