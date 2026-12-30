// 启动打包好的应用，确认界面能显示、自带的 Claude Code 能运行。
// 交叉打包的应用在这台机器上不能运行，只检查签名和架构。
// 用法：node scripts/smoke.mjs
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate } from './evaluate.mjs';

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

let text = '';
for (let attempt = 0; attempt < 80 && !text.includes('还没有项目'); attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  text = await evaluate(PORT, 'document.body.innerText').catch(() => '');
}
// Windows 的窗口按钮要画在我们的顶栏里，并且不能压住内容。
const titleBar = windows
  ? await evaluate(
      PORT,
      `(() => {
        const { visible } = navigator.windowControlsOverlay;
        const area = navigator.windowControlsOverlay.getTitlebarAreaRect();
        const covered = [...document.querySelectorAll('.topbar > *')].some(
          (element) => element.getBoundingClientRect().right > area.right,
        );
        return visible && area.height === 43 && area.right < innerWidth && !covered
          ? 'ok'
          : JSON.stringify({ visible, area, covered, innerWidth });
      })()`,
    )
  : 'ok';
// Windows 上点关闭只收起窗口，再次打开应用时恢复显示。
async function closeAndReopen() {
  const visibility = () => evaluate(PORT, 'document.visibilityState').catch(() => '应用退出了');
  const waitFor = async (wanted) => {
    let state = '';
    for (let attempt = 0; attempt < 40; attempt += 1) {
      state = await visibility();
      if (state === wanted) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    child.kill();
    throw new Error(`窗口状态应该是 ${wanted}，实际是 ${state}`);
  };
  // 不带 /F 时发送的是关闭窗口的消息，和点关闭按钮一样。
  execFileSync('taskkill', ['/PID', String(child.pid)]);
  await waitFor('hidden');
  spawn(executable, [`--user-data-dir=${profile}`], { stdio: 'ignore' });
  await waitFor('visible');
  console.log('关闭后在后台运行，再次打开能恢复');
}
if (windows) await closeAndReopen();
child.kill();
if (titleBar !== 'ok') throw new Error(`标题栏不对：${titleBar}`);
if (!text.includes('还没有项目')) throw new Error(`界面没有显示出来：${text.slice(0, 300)}`);
console.log('界面正常');
process.exit(0);
