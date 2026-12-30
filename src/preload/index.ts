import { type AlvearyApi, IPC } from '@shared/ipc';
import { contextBridge, ipcRenderer } from 'electron';

const api: AlvearyApi = {
  platform: process.platform,
  detectAgents: () => ipcRenderer.invoke(IPC.detectAgents),
  magpieStatus: () => ipcRenderer.invoke(IPC.magpieStatus),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
};

contextBridge.exposeInMainWorld('alveary', api);
