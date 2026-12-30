import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsStore } from './settings-store';

describe('SettingsStore', () => {
  let directory: string;
  let file: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'alveary-settings-'));
    file = join(directory, 'nested', 'settings.json');
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('defaults to the paper theme when there is no file', async () => {
    expect(await new SettingsStore(file).load()).toEqual({ theme: 'paper', autoUpdate: true });
  });

  it('survives a corrupt file', async () => {
    const corrupt = join(directory, 'settings.json');
    await writeFile(corrupt, '{ nope');
    expect(await new SettingsStore(corrupt).load()).toEqual({ theme: 'paper', autoUpdate: true });
  });

  it('persists updates and rejects unknown themes', async () => {
    const store = new SettingsStore(file);
    await store.update({ theme: 'dark' });
    expect(await new SettingsStore(file).load()).toEqual({ theme: 'dark', autoUpdate: true });
    await store.update({ theme: 'neon', extra: true });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ theme: 'paper', autoUpdate: true });
  });

  it('applies concurrent updates in order', async () => {
    const store = new SettingsStore(file);
    await Promise.all([store.update({ theme: 'dark' }), store.update({ theme: 'cool' })]);
    expect(store.value).toEqual({ theme: 'cool', autoUpdate: true });
  });
});
