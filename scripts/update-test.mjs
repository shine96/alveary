// 打包一个 0.0.0000 版，让它从本地服务器升级到 dist 里准备发布的安装包。
// 先运行 npm run package，再运行 node scripts/update-test.mjs。
// 会改写 out/，之后要重新构建。Windows 上会真的安装应用，所以只在 CI 里运行。
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate } from './evaluate.mjs';

const windows = process.platform === 'win32';
if (windows && !process.env.CI) throw new Error('这个测试会安装应用，只能在 CI 里运行');

const FEED_PORT = 8378;
const DEBUG_PORT = 9378;
const { releaseVersion } = JSON.parse(readFileSync('package.json', 'utf8'));
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const installer = readdirSync('dist').find((name) =>
  name.endsWith(`-${process.arch}.${windows ? 'exe' : 'dmg'}`),
);
if (!installer) throw new Error('dist 里没有这台电脑的安装包');

// 1. 旧版本
const env = {
  ...process.env,
  ALVEARY_TEST_VERSION: '0.0.0000',
  ALVEARY_TEST_RELEASES_URL: `http://127.0.0.1:${FEED_PORT}`,
};
const node = (...args) => execFileSync(process.execPath, args, { env, stdio: 'inherit' });
node('node_modules/electron-vite/bin/electron-vite.js', 'build', '--logLevel', 'warn');
node(
  'node_modules/electron-builder/cli.js',
  ...['--config', 'electron-builder.config.mjs', '--publish', 'never'],
  ...(windows ? ['--win', 'nsis'] : ['--mac', 'dir']),
  `--${process.arch}`,
);

// 2. 本地发布页
const sums = `${digest(join('dist', installer))}  ${installer}\n`;
const server = createServer((request, response) => {
  if (request.url === '/latest/download/SHA256SUMS.txt') return response.end(sums);
  if (request.url !== `/download/v${releaseVersion}/${installer}`) {
    response.statusCode = 404;
    return response.end();
  }
  const file = join('dist', installer);
  response.setHeader('content-length', statSync(file).size);
  createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(FEED_PORT, '127.0.0.1', resolve));

// 3. 安装并启动旧版本
const temporary = mkdtempSync(join(tmpdir(), 'alveary-update-test-'));
let executable;
let installedAsar;
let builtAsar;
if (windows) {
  execFileSync(join('dist-test', 'Alveary-0.0.0000-win-x64.exe'), ['/S']);
  const programs = join(process.env.LOCALAPPDATA, 'Programs');
  const folder = readdirSync(programs).find((name) => name.toLowerCase() === 'alveary');
  executable = join(programs, folder, 'Alveary.exe');
  installedAsar = join(programs, folder, 'resources', 'app.asar');
  builtAsar = join('dist', 'win-unpacked', 'resources', 'app.asar');
} else {
  const root = process.arch === 'arm64' ? 'mac-arm64' : 'mac';
  const app = join(temporary, 'Alveary.app');
  execFileSync('ditto', [join('dist-test', root, 'Alveary.app'), app]);
  executable = join(app, 'Contents', 'MacOS', 'Alveary');
  installedAsar = join(app, 'Contents', 'Resources', 'app.asar');
  builtAsar = join('dist', root, 'Alveary.app', 'Contents', 'Resources', 'app.asar');
}
if (digest(installedAsar) === digest(builtAsar)) throw new Error('装上的不是旧版本');

const args = [
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${join(temporary, 'data')}`,
];
const launch = () => spawn(executable, args, { stdio: 'ignore', detached: true }).unref();
const stop = () => {
  try {
    if (windows) execFileSync('taskkill', ['/F', '/T', '/IM', 'Alveary.exe'], { stdio: 'ignore' });
    // 只结束这次测试临时文件夹里的应用。
    else execFileSync('pkill', ['-f', temporary]);
  } catch {
    // 已经退出了。
  }
};

async function until(what, check, seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return console.log(`通过：${what}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const ui = await evaluate(DEBUG_PORT, 'document.body.innerText').catch(() => '');
  throw new Error(`没有等到：${what}\n${ui}`);
}
const shows = (text) => async () =>
  (await evaluate(DEBUG_PORT, 'document.body.innerText')).includes(text);
const click = (text) =>
  evaluate(
    DEBUG_PORT,
    `[...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`,
  );

try {
  launch();
  await until('旧版本启动', shows('Alveary 0.0.0000'), 40);
  await click('Alveary 0.0.0000');
  await until('自动下载并准备好新版本', shows('重启并更新'), 90);
  await click('重启并更新');
  await until('应用换成了新版本', async () => digest(installedAsar) === digest(builtAsar), 90);
  if (windows) {
    // 安装程序打开新版本时不带调试参数，所以先确认它开了，再自己启动一次。
    const running = async () =>
      execFileSync('tasklist', ['/FI', 'IMAGENAME eq Alveary.exe'], { encoding: 'utf8' }).includes(
        'Alveary.exe',
      );
    await until('新版本自动打开', running, 60);
    await new Promise((resolve) => setTimeout(resolve, 3000));
    stop();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    launch();
  }
  await until('新版本界面正常', shows(`Alveary ${releaseVersion}`), 60);
} finally {
  stop();
  server.closeAllConnections();
  server.close();
}
process.exit(0);
