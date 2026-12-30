import { join } from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import { registerIpc } from './ipc';
import { SettingsStore } from './settings-store';
import { createWindow } from './window';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  void app.whenReady().then(async () => {
    // 界面不需要摄像头、定位之类的网页权限，一律拒绝。
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, done) =>
      done(false),
    );

    const settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'));
    await settings.load();
    registerIpc(settings);
    createWindow(settings.value.theme);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(settings.value.theme);
    });
  });
}
