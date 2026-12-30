// 启动打包好的应用，确认界面能显示、自带的 Claude Code 能运行。
// 交叉打包的应用在这台机器上不能运行，只检查签名和架构。
// 用法：node scripts/smoke.mjs
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const windows = process.platform === 'win32';
const root = readdirSync('dist').find((name) => /^(mac|win)/.test(name) && !name.includes('.'));
if (!root) throw new Error('dist 里没有打包好的应用');
const arch = root.endsWith('arm64') ? 'arm64' : 'x64';
const app = windows ? join('dist', root) : join('dist', root, 'Alveary.app', 'Contents');
const executable = windows ? join(app, 'Alveary.exe') : join(app, 'MacOS', 'Alveary');
const resources = join(app, windows ? 'resources' : 'Resources');
const claude = join(
  resources,
  'app.asar.unpacked/node_modules/@anthropic-ai',
  `claude-agent-sdk-${process.platform}-${arch}`,
  windows ? 'claude.exe' : 'claude',
);
if (!existsSync(claude)) throw new Error(`缺少 ${claude}`);

// 签名无效的应用在 Apple 芯片上打不开。
if (!windows) {
  execFileSync('codesign', ['--verify', '--deep', '--strict', join('dist', root, 'Alveary.app')]);
  console.log('签名有效');
}

if (arch !== process.arch) {
  for (const file of [executable, claude]) {
    const actual = execFileSync('lipo', ['-archs', file], { encoding: 'utf8' }).trim();
    if (!actual.includes(arch)) throw new Error(`${file} 的架构是 ${actual}，应该是 ${arch}`);
  }
  console.log(`架构是 ${arch}，没有启动测试`);
  process.exit(0);
}
console.log('Claude Code', execFileSync(claude, ['--version'], { encoding: 'utf8' }).trim());

const PORT = 9377;
const profile = mkdtempSync(join(tmpdir(), 'alveary-smoke-'));
const child = spawn(executable, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], {
  stdio: 'inherit',
});
child.on('error', (error) => {
  throw error;
});

async function readUi() {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = pages.find((candidate) => candidate.type === 'page');
  if (!page) return '';
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const text = await new Promise((resolve) => {
    socket.onmessage = (event) => resolve(JSON.parse(event.data).result?.result?.value ?? '');
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: 'document.body.innerText' },
      }),
    );
  });
  socket.close();
  return text;
}

let text = '';
for (let attempt = 0; attempt < 80 && !text.includes('还没有蜂巢'); attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  text = await readUi().catch(() => '');
}
child.kill();
if (!text.includes('还没有蜂巢')) throw new Error(`界面没有显示出来：${text.slice(0, 300)}`);
console.log('界面正常');
process.exit(0);
