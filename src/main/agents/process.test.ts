import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { killTree } from './process';

// 子进程刚启动就停下，曾经约有十分之一会漏掉。
it.skipIf(process.platform === 'win32')(
  'stops children that are just starting',
  async () => {
    const started = Date.now();
    for (let round = 0; round < 60; round += 1) {
      const child = spawn('/bin/sh', ['-c', 'echo x; sleep 20'], {
        detached: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      await once(child.stdout, 'data');
      killTree(child);
      await once(child, 'close');
    }
    expect(Date.now() - started).toBeLessThan(15_000);
  },
  20_000,
);
