import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RuntimeDefinition } from '@shared/agents';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detectRuntime, searchPath } from './detect';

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
    expect(await detectRuntime(runtime, [directory])).toEqual({ ...runtime, installed: false });
  });

  it('reads the version', async () => {
    const path = await install('echo "fake-agent v1.24.3 (build 9)"');
    expect(await detectRuntime(runtime, [directory])).toEqual({
      ...runtime,
      installed: true,
      path,
      version: '1.24.3',
    });
  });

  it('still counts as installed when --version fails', async () => {
    const path = await install('exit 1');
    expect(await detectRuntime(runtime, [directory])).toEqual({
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
