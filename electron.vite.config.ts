import { createHash } from 'node:crypto';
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

/**
 * 外壳的指纹：热更新换不掉的部分。其中任何一项变了，旧版本就要下载完整安装包。
 * 三个系统要算出同样的结果，所以忽略换行符的差别。
 */
function shellId(): string {
  const versionOf = (name: string): string =>
    JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version;
  const hash = createHash('sha256')
    .update(versionOf('electron'))
    .update(versionOf('@anthropic-ai/claude-agent-sdk'))
    .update(readFileSync('build/icon.png'));
  for (const file of [
    'electron-builder.config.mjs',
    'src/main/bootstrap.ts',
    'src/main/updates/code-store.ts',
  ]) {
    hash.update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n'));
  }
  return hash.digest('hex').slice(0, 12);
}

/** 版本号只写在界面里。写进主进程的话，每个版本的主进程都不同，就不能只换界面了。 */
const appInfo: Plugin = {
  name: 'alveary-app-info',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'app.json',
      source: JSON.stringify({ version: releaseVersion, shell: shellId() }),
    });
  },
};

export default defineConfig({
  main: {
    define: {
      __RELEASES_URL__: JSON.stringify(releasesUrl),
    },
    resolve: { alias },
    build: {
      // 热更新的代码不在应用里，找不到 node_modules，所以依赖要打包进来。
      externalizeDeps: false,
      rollupOptions: {
        input: { bootstrap: 'src/main/bootstrap.ts', index: 'src/main/index.ts' },
        external: ['original-fs'],
      },
    },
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
    plugins: [react(), contentSecurityPolicy, appInfo],
  },
});
