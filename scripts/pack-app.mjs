// 把 out/ 打成热更新用的应用代码包，三个系统通用。先运行 npm run build。
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPackage } from '@electron/asar';

/** 返回代码包的文件名。应用按这个格式找它，见 src/main/updates/manifest.ts。 */
export async function packApp(out, destination) {
  const { version, shell } = JSON.parse(readFileSync(join(out, 'renderer', 'app.json'), 'utf8'));
  const name = `Alveary-${version}-app-${shell}.bin`;
  const staging = mkdtempSync(join(tmpdir(), 'alveary-pack-'));
  try {
    cpSync(out, join(staging, 'out'), { recursive: true });
    // 里面的 "type": "module" 决定了主进程代码按 ES 模块加载。
    copyFileSync('package.json', join(staging, 'package.json'));
    mkdirSync(destination, { recursive: true });
    await createPackage(staging, join(destination, name));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return name;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(await packApp('out', 'dist'));
}
