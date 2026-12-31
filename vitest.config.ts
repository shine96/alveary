import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@shared': resolve(import.meta.dirname, 'src/shared'), 'original-fs': 'node:fs' },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // 有的测试要连续启动好几个真实进程，构建机比本机慢几倍，默认的 5 秒不够。
    testTimeout: 20_000,
  },
});
