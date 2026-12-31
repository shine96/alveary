import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RuntimeDefinition } from '@shared/agents';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detectRuntime, locate, searchPath } from './detect';

const runtime: RuntimeDefinition = {
  id: 'fake',
  name: 'Fake',
  glyph: 'F',
  transport: 'acp',
  command: 'fake-agent',
  ready: false,
};

// 用 shell 脚本冒充命令，Windows 不能执行。
describe.skipIf(process.platform === 'win32')('detectRuntime', () => {
  let directory: string;
  const install = async (script: string) => {
    const file = join(directory, 'fake-agent');
    await writeFile(file, `#!/bin/sh\n${script}\n`);
    await chmod(file, 0o755);
    return file;
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'alveary-detect-'));
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it('reports a missing command', async () => {
    expect(await detectRuntime(runtime, [directory], [])).toEqual({ ...runtime, installed: false });
  });

  it('reads the version', async () => {
    const path = await install('echo "fake-agent v1.24.3 (build 9)"');
    expect(await detectRuntime(runtime, [directory], [])).toEqual({
      ...runtime,
      installed: true,
      path,
      version: '1.24.3',
    });
  });

  it.skipIf(process.platform !== 'darwin')('finds the agent inside a desktop app', async () => {
    const contents = join(directory, 'DSH NEXT.app', 'Contents');
    const script = join(contents, 'Resources/app/node_modules/@deepseek-ai/dsh/lib/bin.js');
    const program = join(contents, 'MacOS', 'DSH NEXT');
    const dsh = { ...runtime, id: 'dsh', command: 'dsh' };
    await mkdir(join(contents, 'MacOS'), { recursive: true });
    await writeFile(program, '#!/bin/sh\necho "$ELECTRON_RUN_AS_NODE.2.3 $1"\n', { mode: 0o755 });
    expect(await locate(dsh, [], [directory])).toBeUndefined();
    await mkdir(join(script, '..'), { recursive: true });
    await writeFile(script, '');
    expect(await locate(dsh, [], [directory])).toEqual({
      path: program,
      app: 'DSH NEXT',
      args: [script],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    expect(await detectRuntime(dsh, [], [directory])).toMatchObject({
      installed: true,
      app: 'DSH NEXT',
      version: '1.2.3',
    });
    expect(await locate(runtime, [], [directory])).toBeUndefined();
  });

  it('looks where npm puts global commands, even when only node is linked', async () => {
    const real = join(await realpath(directory), 'node-home', 'bin');
    const linked = join(directory, 'linked');
    await mkdir(real, { recursive: true });
    await mkdir(linked);
    await writeFile(join(real, 'node'), '');
    await symlink(join(real, 'node'), join(linked, 'node'));
    await writeFile(join(directory, '.npmrc'), 'prefix=~/own\n');
    const result = searchPath(linked, directory);
    expect(result).toContain(real);
    expect(result).toContain(join(directory, 'own', 'bin'));
  });

  it('still counts as installed when --version fails', async () => {
    const path = await install('exit 1');
    expect(await detectRuntime(runtime, [directory], [])).toEqual({
      ...runtime,
      installed: true,
      path,
    });
  });
});

it.skipIf(process.platform === 'win32')(
  'searchPath keeps PATH first and adds common locations once',
  () => {
    const result = searchPath('/custom:/usr/local/bin', '/home/me');
    expect(result.slice(0, 2)).toEqual(['/custom', '/usr/local/bin']);
    expect(result).toContain('/home/me/.local/bin');
    expect(result.filter((entry) => entry === '/usr/local/bin')).toHaveLength(1);
  },
);
