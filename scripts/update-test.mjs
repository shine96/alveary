// 打包一个 0.0.0000 版，先从本地服务器热更新三次，再升级到 dist 里准备发布的安装包。
// 先运行 npm run package，再运行 node scripts/update-test.mjs。
// 会改写 out/，之后要重新构建。Windows 上会真的安装应用，所以只在 CI 里运行。
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  createReadStream,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate } from './evaluate.mjs';
import { packApp } from './pack-app.mjs';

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
const temporary = mkdtempSync(join(tmpdir(), 'alveary-update-test-'));
const packages = join(temporary, 'packages');

/** 用旧版本的代码改出一个热更新包，返回它的文件名。 */
async function makePackage(version, change) {
  const out = join(temporary, `out-${version}`);
  cpSync('out', out, { recursive: true });
  const info = join(out, 'renderer', 'app.json');
  writeFileSync(info, JSON.stringify({ ...JSON.parse(readFileSync(info, 'utf8')), version }));
  // 界面显示的版本号是构建时写进去的。
  const assets = join(out, 'renderer', 'assets');
  for (const name of readdirSync(assets).filter((file) => file.endsWith('.js'))) {
    const file = join(assets, name);
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('0.0.0000', version));
  }
  change(join(out, 'main', 'index.js'));
  return packApp(out, packages);
}
const interfaceOnly = await makePackage('0.0.0001', () => {});
const newMain = await makePackage('0.0.0002', (main) => appendFileSync(main, '\n// changed\n'));
const broken = await makePackage('0.0.0003', (main) => writeFileSync(main, 'throw new Error();'));

const offered = new Map();
let sums = '';
function offer(folder, name) {
  offered.set(name, join(folder, name));
  sums = `${digest(join(folder, name))}  ${name}\n`;
}
offer(packages, interfaceOnly);
const server = createServer((request, response) => {
  if (request.url === '/latest/download/SHA256SUMS.txt') return response.end(sums);
  const file = offered.get(request.url.split('/').at(-1));
  if (!file) {
    response.statusCode = 404;
    return response.end();
  }
  response.setHeader('content-length', statSync(file).size);
  createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(FEED_PORT, '127.0.0.1', resolve));

// 3. 安装并启动旧版本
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

/** 版本号在设置的“更新”分组里。界面还没好时 click 会没有效果，由 until 重试。 */
const showsVersion = (version) => async () => {
  await click('设置');
  await new Promise((resolve) => setTimeout(resolve, 200));
  await click('更新');
  await new Promise((resolve) => setTimeout(resolve, 200));
  return shows(`Alveary ${version}`)();
};

try {
  launch();
  await until('旧版本启动', showsVersion('0.0.0000'), 40);
  const browserId = async () =>
    (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json())
      .webSocketDebuggerUrl;
  const firstProcess = await browserId();
  await until('只改了界面的版本自动下载', shows('更新界面'), 30);
  await click('更新界面');
  await until('界面换成 0.0.0001', showsVersion('0.0.0001'), 20);
  if ((await browserId()) !== firstProcess) throw new Error('只换界面时不应该重启');

  offer(packages, newMain);
  await click('检查更新');
  await until('改了主进程的版本下载好', shows('重启并更新'), 20);
  await click('重启并更新');
  await until('重启后是 0.0.0002', showsVersion('0.0.0002'), 40);
  if ((await browserId()) === firstProcess) throw new Error('主进程没有重启');

  offer(packages, broken);
  await until('启动不了的版本下载好', shows('重启并更新'), 30);
  await click('重启并更新');
  await until('自动退回 0.0.0002', showsVersion('0.0.0002'), 40);
  await until('不再安装启动不了的版本', shows('0.0.0003 启动不了'), 30);

  offer('dist', installer);
  await click('检查更新');
  await until('完整安装包下载并准备好', shows('重启并更新'), 90);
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
  await until('新版本界面正常', showsVersion(releaseVersion), 60);
  if (!windows) {
    // 残留的旧版本会挡住下一次更新，也白占几百 MB。
    const clean = async () => !readdirSync(temporary).some((name) => name.startsWith('.Alveary-'));
    await until('旧版本已清理', clean, 30);
  }
} finally {
  stop();
  server.closeAllConnections();
  server.close();
}
process.exit(0);
