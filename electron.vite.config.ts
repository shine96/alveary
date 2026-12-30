import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') };

// 这两个环境变量只给 scripts/update-test.mjs 用，正式构建不设置。
const releaseVersion: string =
  process.env.ALVEARY_TEST_VERSION ??
  JSON.parse(readFileSync('package.json', 'utf8')).releaseVersion;
const releasesUrl =
  process.env.ALVEARY_TEST_RELEASES_URL ?? 'https://github.com/shine96/alveary/releases';

/** 只在打包时写入：开发服务器的热更新需要内联脚本和 WebSocket。 */
const contentSecurityPolicy: Plugin = {
  name: 'alveary-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:",
      },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  main: {
    define: {
      __RELEASE_VERSION__: JSON.stringify(releaseVersion),
      __RELEASES_URL__: JSON.stringify(releasesUrl),
    },
    resolve: { alias },
  },
  preload: {
    resolve: { alias },
    build: {
      // 沙箱里的 preload 只能是 CommonJS。
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    define: { __RELEASE_VERSION__: JSON.stringify(releaseVersion) },
    resolve: { alias },
    plugins: [react(), contentSecurityPolicy],
  },
});
