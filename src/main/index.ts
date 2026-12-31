import { join } from 'node:path';
import { IPC_EVENT } from '@shared/ipc';
import { app, BrowserWindow, net, safeStorage, session } from 'electron';
import { acpDriver } from './agents/acp/driver';
import { claudeCodeDriver } from './agents/claude-code';
import { AgentInstaller } from './agents/install';
import { refreshShellPath } from './agents/shell-path';
import { showWindow, startBackground } from './background';
import { AuditLog } from './hives/audit-log';
import { SoulStore } from './hives/soul-store';
import { HiveStore } from './hives/store';
import { registerIpc } from './ipc';
import { ModelGateway } from './providers/gateway';
import { createSend } from './providers/http';
import { ProviderStore } from './providers/store';
import { ConversationStore } from './sessions/conversations';
import { SessionManager } from './sessions/manager';
import { SettingsStore } from './settings-store';
import { startUpdates } from './updates';
import { createWindow } from './window';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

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
      join(data, 'workspaces'),
    );
    const providers = new ProviderStore(join(data, 'providers.json'), {
      isAvailable: () =>
        safeStorage.isEncryptionAvailable() &&
        // Linux 没有钥匙串时会退回固定密码，等于没加密。
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
      encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
      decrypt: (secret) => safeStorage.decryptString(Buffer.from(secret, 'base64')),
    });
    await Promise.all([settings.load(), hives.load()]);
    await providers.load(hives.snapshot.bots.map((bot) => bot.model));
    // Chromium 的网络栈会用系统代理和系统证书，Node 的不会。
    const send = createSend((url, init) => net.fetch(url as string, init));
    const gateway = new ModelGateway((id) => providers.connect(id), send);
    const broadcast = (channel: string, payload: unknown) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
    };
    void refreshShellPath();
    const installer = new AgentInstaller((list) => broadcast(IPC_EVENT.installsChanged, list));
    const conversations = new ConversationStore(join(data, 'conversations'));
    const sessions = new SessionManager(
      hives,
      audit,
      { 'claude-agent-sdk': claudeCodeDriver, acp: acpDriver(join(data, 'agents')) },
      gateway,
      conversations,
      {
        session: (changed) => broadcast(IPC_EVENT.sessionChanged, changed),
        hives: (changed) => broadcast(IPC_EVENT.hivesChanged, changed),
      },
      data,
    );
    sessions.restore();
    app.on('will-quit', () => {
      sessions.stopAll();
      installer.stopAll();
      conversations.flush();
      void gateway.stop();
    });
    const updater = startUpdates(
      () => settings.value.autoUpdate,
      (state) => broadcast(IPC_EVENT.updateChanged, state),
    );
    registerIpc({
      installer,
      settings,
      providers,
      send,
      hives,
      audit,
      pickedFolders,
      sessions,
      updater,
    });
    startBackground(() => createWindow(settings.value.theme));
  });
}
