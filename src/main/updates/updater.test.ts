import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UpdateState } from '@shared/update';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findRelease, isNewer } from './manifest';
import { type Installer, Updater } from './updater';

const content = 'new version';
const sha256 = createHash('sha256').update(content).digest('hex');
const sums = (version: string, hash = sha256) =>
  `${'0'.repeat(64)}  Alveary-${version}-win-x64.exe\n${hash}  Alveary-${version}-mac-x64.dmg\n`;

describe('manifest', () => {
  it('finds the installer of this platform', () => {
    expect(findRelease(sums('0.0.0002'), 'mac-x64')).toEqual({
      version: '0.0.0002',
      file: 'Alveary-0.0.0002-mac-x64.dmg',
      sha256,
    });
    expect(findRelease(sums('0.0.0002'), 'mac-arm64')).toBeNull();
  });

  it('ignores names that could leave the download folder', () => {
    expect(findRelease(`${sha256}  ../Alveary-0.0.0002-mac-x64.dmg`, 'mac-x64')).toBeNull();
    expect(findRelease(`${sha256}  Alveary-0.0.2/../x-mac-x64.dmg`, 'mac-x64')).toBeNull();
  });

  it('compares versions as numbers', () => {
    expect(isNewer('0.0.0010', '0.0.0009')).toBe(true);
    expect(isNewer('1.0.0', '0.0.9999')).toBe(true);
    expect(isNewer('0.0.0001', '0.0.0001')).toBe(false);
    expect(isNewer('0.0.0001', '0.0.0002')).toBe(false);
  });
});

describe('Updater', () => {
  let folder: string;
  let prepared: string[];
  let installs: boolean[];
  let states: UpdateState[];
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'alveary-update-'));
    [prepared, installs, states] = [[], [], []];
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  const create = (
    responses: Record<string, () => Response>,
    installer: Partial<Installer> = {},
    code?: ConstructorParameters<typeof Updater>[0]['code'],
  ) =>
    new Updater({
      currentVersion: () => '0.0.0001',
      releasesUrl: 'https://releases.test',
      target: 'mac-x64',
      folder: join(folder, 'updates'),
      fetch: async (url) => {
        const respond = responses[url.replace('https://releases.test/', '')];
        if (!respond) throw new Error(`net::ERR ${url}`);
        return respond();
      },
      installer: {
        assertWritable: async () => {},
        prepare: async (file) => {
          prepared.push(await readFile(file, 'utf8'));
          return 'install';
        },
        install: (relaunch) => void installs.push(relaunch),
        ...installer,
      },
      ...(code ? { code } : {}),
      notify: (state) => void states.push(state),
    });
  const feed = (version: string, hash?: string) => ({
    'latest/download/SHA256SUMS.txt': () => new Response(sums(version, hash)),
    [`download/v${version}/Alveary-${version}-mac-x64.dmg`]: () =>
      new Response(content, { headers: { 'content-length': String(content.length) } }),
  });

  it('downloads a newer version and installs it once', async () => {
    const updater = create(feed('0.0.0002'));
    expect(updater.install(true)).toBe(false);
    await updater.check();
    expect(updater.state).toEqual({ status: 'ready', version: '0.0.0002', kind: 'install' });
    expect(states).toContainEqual({ status: 'downloading', version: '0.0.0002', percent: 100 });
    expect(prepared).toEqual([content]);
    expect(updater.install(true)).toBe(true);
    // 退出时会再调用一次，不能重复安装。
    expect(updater.install(false)).toBe(false);
    expect(installs).toEqual([true]);
  });

  describe('with an app package', () => {
    const file = (shell: string) => `Alveary-0.0.0002-app-${shell}.bin`;
    const responses = (shell: string) => ({
      ...feed('0.0.0002'),
      'latest/download/SHA256SUMS.txt': () =>
        new Response(`${sums('0.0.0002')}${sha256}  ${file(shell)}\n`),
      [`download/v0.0.0002/${file(shell)}`]: () => new Response(content),
    });
    const code = (failed: string | null = null) => ({
      target: 'app-aaaaaaaaaaaa',
      failedVersion: () => failed,
      installer: {
        assertWritable: async () => {},
        prepare: async () => 'reload' as const,
        install: () => {},
      },
    });

    it('prefers it and keeps running when only the interface changed', async () => {
      const updater = create(responses('aaaaaaaaaaaa'), {}, code());
      await updater.check();
      expect(updater.state).toEqual({ status: 'ready', version: '0.0.0002', kind: 'reload' });
      expect(updater.install(true)).toBe(false);
      expect(updater.state).toEqual({ status: 'latest' });
      expect(prepared).toEqual([]);
    });

    it('uses the full installer when the shell changed', async () => {
      const updater = create(responses('bbbbbbbbbbbb'), {}, code());
      await updater.check();
      expect(updater.state).toMatchObject({ status: 'ready', kind: 'install' });
    });

    it('does not install a version that failed to start', async () => {
      const updater = create(responses('aaaaaaaaaaaa'), {}, code('0.0.0002'));
      await updater.check();
      expect(updater.state).toMatchObject({
        status: 'failed',
        message: expect.stringContaining('退回 0.0.0001'),
      });
    });
  });

  it('does nothing when already on the latest version', async () => {
    const updater = create(feed('0.0.0001'));
    await updater.check();
    expect(updater.state).toEqual({ status: 'latest' });
    expect(prepared).toEqual([]);
  });

  it('never installs a file with the wrong checksum', async () => {
    const updater = create(feed('0.0.0002', 'f'.repeat(64)));
    await updater.check();
    expect(updater.state).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('校验'),
    });
    expect(prepared).toEqual([]);
    expect(await readdir(join(folder, 'updates'))).toEqual([]);
    expect(updater.install(true)).toBe(false);
  });

  it('explains network errors and can try again', async () => {
    const responses: Record<string, () => Response> = {};
    const updater = create(responses);
    await updater.check();
    expect(updater.state).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('网络'),
    });
    Object.assign(responses, feed('0.0.0002'));
    await updater.check();
    expect(updater.state.status).toBe('ready');
  });

  it('checks the location before downloading and reports a failed install', async () => {
    const blocked = create(feed('0.0.0002'), {
      assertWritable: () => Promise.reject(new Error('不能写入')),
    });
    await blocked.check();
    expect(blocked.state).toEqual({ status: 'failed', message: '不能写入' });
    expect(states.some((state) => state.status === 'downloading')).toBe(false);

    const failing = create(feed('0.0.0002'), {
      install: () => {
        throw new Error('没能装上');
      },
    });
    await failing.check();
    expect(failing.install(true)).toBe(false);
    expect(failing.state).toEqual({ status: 'failed', message: '没能装上' });
  });
});
