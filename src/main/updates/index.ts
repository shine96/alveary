import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { UpdateState } from '@shared/update';
import { app, net } from 'electron';
import { MacInstaller, WindowsInstaller } from './installers';
import { Updater } from './updater';

const FIRST_CHECK_MS = 5_000;
const INTERVAL_MS = 4 * 60 * 60 * 1000;

/** 开发模式和没有安装包的系统返回 `null`。 */
export function startUpdates(
  isEnabled: () => boolean,
  notify: (state: UpdateState) => void,
): Updater | null {
  const system = { darwin: 'mac', win32: 'win' }[process.platform as string];
  if (!app.isPackaged || !system) return null;

  const folder = join(app.getPath('userData'), 'updates');
  const mac = system === 'mac' ? new MacInstaller(app.getPath('exe'), folder) : null;
  const updater = new Updater({
    currentVersion: __RELEASE_VERSION__,
    releasesUrl: __RELEASES_URL__,
    target: `${system}-${process.arch}`,
    folder,
    // net.fetch 会使用系统代理，Node 自带的 fetch 不会。
    fetch: (url, init) => net.fetch(url, init),
    installer: mac ?? new WindowsInstaller(folder),
    notify,
  });

  const check = () => {
    if (isEnabled()) void updater.check();
  };
  const start = async () => {
    // Windows 的安装程序可能还没退出，删不掉就等下次启动。
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    await mac?.cleanUp();
    check();
  };
  setTimeout(() => void start(), FIRST_CHECK_MS);
  setInterval(check, INTERVAL_MS);
  // 没点“重启并更新”的，退出时顺便装好。
  app.on('will-quit', () => updater.install(false));
  return updater;
}
