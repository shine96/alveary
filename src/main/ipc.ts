import { writeFile } from 'node:fs/promises';
import { IPC } from '@shared/ipc';
import type { ModelsResult } from '@shared/providers';
import { app, BrowserWindow, dialog, type IpcMainInvokeEvent, ipcMain, shell } from 'electron';
import { detectRuntimes } from './agents/detect';
import type { AgentInstaller } from './agents/install';
import { type AuditLog, toCsv } from './hives/audit-log';
import type { HiveStore } from './hives/store';
import { fetchModels } from './providers/connection';
import type { Send } from './providers/http';
import type { ProviderStore } from './providers/store';
import type { SessionManager } from './sessions/manager';
import { listSkills } from './sessions/skills';
import type { SettingsStore } from './settings-store';
import type { Updater } from './updates/updater';
import { applyTheme } from './window';

/** 只接受我们自己窗口的主框架发来的调用。 */
function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error('Rejected IPC call from an untrusted frame');
  }
  return window;
}

function handle<Result>(
  channel: string,
  run: (input: unknown, window: BrowserWindow) => Result | Promise<Result>,
): void {
  ipcMain.handle(channel, (event, input: unknown) => run(input, trustedWindow(event)));
}

interface Services {
  installer: AgentInstaller;
  settings: SettingsStore;
  providers: ProviderStore;
  send: Send;
  hives: HiveStore;
  audit: AuditLog;
  pickedFolders: Set<string>;
  sessions: SessionManager;
  updater: Updater | null;
}

export function registerIpc({
  installer,
  settings,
  providers,
  send,
  hives,
  audit,
  pickedFolders,
  sessions,
  updater,
}: Services): void {
  const findHive = (id: unknown) => hives.find(id);

  handle(IPC.detectAgents, () => detectRuntimes());
  handle(IPC.listInstalls, () => installer.list);
  handle(IPC.installAgent, (id) => installer.install(id));
  handle(IPC.cancelInstall, (id) => installer.cancel(id));
  handle(IPC.listProviders, () => providers.list);
  handle(IPC.saveProvider, (draft) => providers.save(draft));
  handle(IPC.removeProvider, (id) => providers.remove(id));
  handle(IPC.fetchModels, async (draft): Promise<ModelsResult> => {
    try {
      return { ok: true, models: await fetchModels(providers.connectDraft(draft), send) };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });
  handle(IPC.getSettings, () => settings.value);
  handle(IPC.updateSettings, async (patch) => {
    const saved = await settings.update(patch);
    applyTheme(saved.theme);
    return saved;
  });

  handle(IPC.loadHives, async () => {
    await hives.syncSouls();
    return hives.snapshot;
  });
  handle(IPC.dispatch, async (action) => {
    const result = await hives.dispatch(action);
    sessions.reconcile();
    return result;
  });
  handle(IPC.pickFolder, async (_input, window) => {
    const { filePaths } = await dialog.showOpenDialog(window, {
      title: '选择项目文件夹',
      buttonLabel: '选择',
      properties: ['openDirectory', 'createDirectory'],
    });
    const [folder] = filePaths;
    if (!folder) return null;
    pickedFolders.add(folder);
    return folder;
  });
  handle(IPC.pickFiles, async (_input, window) => {
    const { filePaths } = await dialog.showOpenDialog(window, {
      title: '添加文件',
      buttonLabel: '添加',
      properties: ['openFile', 'multiSelections'],
    });
    sessions.allowFiles(filePaths);
    return filePaths;
  });
  handle(IPC.revealFolder, async (hiveId) => {
    const folder = await hives.openFolder(hiveId);
    if (folder) shell.showItemInFolder(folder);
  });

  handle(IPC.revealSoul, (beeId) => {
    const path = hives.soulPath(beeId);
    if (path) shell.showItemInFolder(path);
  });

  handle(IPC.listSessions, (hiveId) => sessions.list(String(hiveId)));
  handle(IPC.listSkills, (hiveId) => {
    const folder = findHive(hiveId)?.folder;
    return folder ? listSkills(folder) : [];
  });
  handle(IPC.sendPrompt, (input) => sessions.send(input));
  handle(IPC.answerApproval, (input) => {
    const { approvalId, allow } = (input ?? {}) as Record<string, unknown>;
    // 只有明确的 true 才算同意。
    sessions.answer(String(approvalId), allow === true);
  });
  handle(IPC.stopSession, (threadId) => sessions.stop(String(threadId)));
  handle(IPC.clearSession, (input) => {
    const { hiveId, threadId } = (input ?? {}) as Record<string, unknown>;
    return sessions.clear(String(hiveId), String(threadId));
  });

  handle(IPC.listAudit, (hiveId) => audit.list(String(hiveId)));
  handle(IPC.exportAudit, async (hiveId, window) => {
    const hive = findHive(hiveId);
    if (!hive) return false;
    const { filePath } = await dialog.showSaveDialog(window, {
      defaultPath: `${hive.name.replace(/[/\\:]/g, '-')} 审计记录.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (!filePath) return false;
    await writeFile(filePath, toCsv(await audit.list(hive.id)));
    return true;
  });

  handle(IPC.getUpdate, () => {
    // 界面显示出来以后才会调用它，说明这份代码能用。
    updater?.interfaceReady();
    return updater?.state ?? { status: 'unsupported' };
  });
  handle(IPC.checkUpdate, () => updater?.check());
  handle(IPC.installUpdate, () => {
    if (updater?.install(true)) app.quit();
  });
  handle(IPC.openReleases, () => shell.openExternal(__RELEASES_URL__));
}
