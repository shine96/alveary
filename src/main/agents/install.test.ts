import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentInstall } from '@shared/agents';
import { RUNTIMES } from '@shared/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentInstaller, failure, installStep, NO_NODE } from './install';

it('explains a failed installation with the useful lines', () => {
  const lines = [
    'npm http fetch GET 404 https://registry.test/x',
    'npm error code E404',
    'npm error 404 Not Found',
    'npm error A complete log of this run can be found in: /x',
  ];
  expect(failure(lines)).toBe('npm error 404 Not Found');
  expect(failure(['one', 'two', 'three'])).toBe('two three');
  expect(failure([])).toContain('没有说明原因');
});

// 用 shell 脚本冒充 npm，Windows 不能执行。
describe.skipIf(process.platform === 'win32')('AgentInstaller', () => {
  let home: string;
  let bin: string;
  let seen: AgentInstall[][];
  let installer: AgentInstaller;
  const npm = (script: string) =>
    writeFile(join(bin, 'npm'), `#!/bin/sh\necho "$@" >> "$HOME/calls"\n${script}\n`, {
      mode: 0o755,
    });
  const calls = async () => (await readFile(join(home, 'calls'), 'utf8')).trim().split('\n');
  const putKimi = (folder: string) =>
    `mkdir -p "${folder}"; printf '#!/bin/sh\\necho 1.0.0\\n' > "${folder}/kimi"; chmod +x "${folder}/kimi"`;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'alveary-install-'));
    bin = join(home, 'bin');
    await mkdir(bin);
    await writeFile(join(bin, 'node'), '', { mode: 0o755 });
    vi.stubEnv('HOME', home);
    vi.stubEnv('SHELL', '/bin/sh');
    vi.stubEnv('PATH', `${bin}:/usr/bin:/bin`);
    seen = [];
    installer = new AgentInstaller((list) => seen.push(list));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  });

  it('installs with npm, reports progress and leaves nothing behind', async () => {
    await npm(`echo "fetching"; ${putKimi(bin)}`);
    await installer.install('kimi');
    expect((await calls())[0]).toMatch(/^install -g @moonshot-ai\/kimi-code /);
    expect(seen.flat()).toContainEqual({ id: 'kimi', running: true, message: 'fetching' });
    expect(installer.list).toEqual([]);
  });

  it('uses the folder of the user when the global one is read-only', async () => {
    const own = join(home, '.local');
    await npm(
      `case "$*" in *--prefix*) ${putKimi(join(own, 'bin'))};; *) echo "npm error Error: EACCES: permission denied"; exit 243;; esac`,
    );
    await installer.install('kimi');
    expect((await calls())[1]).toContain(`--prefix ${own}`);
    expect(installer.list).toEqual([]);
  });

  it('keeps the reason when it fails, and can be stopped', async () => {
    await npm('echo "npm error 404 Not Found"; exit 1');
    await installer.install('kimi');
    expect(installer.list).toEqual([
      { id: 'kimi', running: false, message: '没有装好：npm error 404 Not Found' },
    ]);
    await npm('echo waiting; sleep 30');
    const work = installer.install('kimi');
    await vi.waitFor(() => expect(installer.list[0]?.message).toBe('waiting'), 5000);
    installer.cancel('kimi');
    await work;
    expect(installer.list).toEqual([]);
  });

  it('does not wait for what the installer leaves running', async () => {
    await npm(`${putKimi(bin)}; sleep 4 &`);
    const started = Date.now();
    await installer.install('kimi');
    expect(Date.now() - started).toBeLessThan(3500);
    expect(installer.list).toEqual([]);
  });

  it('only runs known commands, without a terminal', async () => {
    await installer.install('kimi; rm -rf /');
    await installer.install('codex');
    expect(seen).toEqual([]);
    const hermes = RUNTIMES.find(({ id }) => id === 'hermes');
    const { file, args } = await installStep(hermes ?? {}, []);
    expect(file).toBe('/bin/bash');
    expect(args[1]).toContain('--non-interactive');
    expect(args.at(-1)).toBe('https://hermesagent.com/install.sh');
    const kimi = RUNTIMES.find(({ id }) => id === 'kimi');
    await expect(installStep(kimi ?? {}, [])).rejects.toThrow(NO_NODE);
  });
});
