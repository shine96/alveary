import { readFileSync } from 'node:fs';

const testVersion = process.env.ALVEARY_TEST_VERSION;
const releaseVersion =
  testVersion ?? JSON.parse(readFileSync('package.json', 'utf8')).releaseVersion;

export default {
  appId: 'io.github.shine96.alveary',
  productName: 'Alveary',
  directories: { output: testVersion ? 'dist-test' : 'dist', buildResources: 'build' },
  files: ['out/**', 'package.json'],
  // Claude Code 是可执行文件，不能从 asar 里启动。
  asarUnpack: ['node_modules/@anthropic-ai/claude-agent-sdk-*/**'],
  // 没有原生模块要重新编译。
  npmRebuild: false,
  mac: {
    category: 'public.app-category.productivity',
    target: ['dmg'],
    artifactName: `Alveary-${releaseVersion}-mac-\${arch}.\${ext}`,
    bundleShortVersion: releaseVersion,
    // 没有开发者证书，用临时签名。完全不签名的话，Apple 芯片会拒绝运行。
    identity: '-',
    hardenedRuntime: false,
    // 保留 Anthropic 对 Claude Code 的原始签名。
    signIgnore: ['/claude-agent-sdk-[^/]+/claude$'],
  },
  win: {
    target: ['nsis'],
    artifactName: `Alveary-${releaseVersion}-win-\${arch}.\${ext}`,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
  },
};
