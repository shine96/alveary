import { IPC } from '@shared/ipc';
import { BrowserWindow, type IpcMainInvokeEvent, ipcMain } from 'electron';
import { detectRuntimes } from './agents/detect';
import { getMagpieStatus } from './magpie/client';
import type { SettingsStore } from './settings-store';

/** 只接受我们自己窗口的主框架发来的调用。 */
function assertTrusted(event: IpcMainInvokeEvent): void {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error('Rejected IPC call from an untrusted frame');
  }
}

function handle<Result>(channel: string, run: (input: unknown) => Result | Promise<Result>): void {
  ipcMain.handle(channel, (event, input: unknown) => {
    assertTrusted(event);
    return run(input);
  });
}

export function registerIpc(settings: SettingsStore): void {
  handle(IPC.detectAgents, () => detectRuntimes());
  handle(IPC.magpieStatus, () => getMagpieStatus());
  handle(IPC.getSettings, () => settings.value);
  handle(IPC.updateSettings, (patch) => settings.update(patch));
}
