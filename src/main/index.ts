import { join } from 'node:path';
import { IPC_EVENT } from '@shared/ipc';
import { app, BrowserWindow, session } from 'electron';
import { claudeCodeDriver } from './agents/claude-code';
import { AuditLog } from './hives/audit-log';
import { SoulStore } from './hives/soul-store';
import { HiveStore } from './hives/store';
import { registerIpc } from './ipc';
import { SessionManager } from './sessions/manager';
import { SettingsStore } from './settings-store';
import { startUpdates } from './updates';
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

    const data = app.getPath('userData');
    const settings = new SettingsStore(join(data, 'settings.json'));
    const audit = new AuditLog(join(data, 'audit.jsonl'));
    const pickedFolders = new Set<string>();
    const hives = new HiveStore(
      join(data, 'hives.json'),
      audit,
      new SoulStore(join(data, 'bots')),
      (folder) => pickedFolders.has(folder),
    );
    await Promise.all([settings.load(), hives.load()]);
    const broadcast = (channel: string, payload: unknown) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
    };
    const sessions = new SessionManager(
      hives,
      audit,
      { 'claude-agent-sdk': claudeCodeDriver },
      {
        session: (changed) => broadcast(IPC_EVENT.sessionChanged, changed),
        hives: (changed) => broadcast(IPC_EVENT.hivesChanged, changed),
      },
    );
    app.on('will-quit', () => sessions.stopAll());
    const updater = startUpdates(
      () => settings.value.autoUpdate,
      (state) => broadcast(IPC_EVENT.updateChanged, state),
    );
    registerIpc({ settings, hives, audit, pickedFolders, sessions, updater });
    createWindow(settings.value.theme);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(settings.value.theme);
    });
  });
}
