import { type AlvearyApi, IPC, IPC_EVENT } from '@shared/ipc';
import { contextBridge, ipcRenderer } from 'electron';

function subscribe<Payload>(channel: string, listener: (payload: Payload) => void): () => void {
  const handler = (_event: unknown, payload: Payload) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

const api: AlvearyApi = {
  platform: process.platform,
  detectAgents: () => ipcRenderer.invoke(IPC.detectAgents),
  listInstalls: () => ipcRenderer.invoke(IPC.listInstalls),
  installAgent: (id) => ipcRenderer.invoke(IPC.installAgent, id),
  cancelInstall: (id) => ipcRenderer.invoke(IPC.cancelInstall, id),
  onInstallsChanged: (listener) => subscribe(IPC_EVENT.installsChanged, listener),
  listProviders: () => ipcRenderer.invoke(IPC.listProviders),
  saveProvider: (draft) => ipcRenderer.invoke(IPC.saveProvider, draft),
  removeProvider: (id) => ipcRenderer.invoke(IPC.removeProvider, id),
  fetchModels: (draft) => ipcRenderer.invoke(IPC.fetchModels, draft),
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  loadHives: () => ipcRenderer.invoke(IPC.loadHives),
  dispatch: (action) => ipcRenderer.invoke(IPC.dispatch, action),
  pickFolder: () => ipcRenderer.invoke(IPC.pickFolder),
  pickFiles: () => ipcRenderer.invoke(IPC.pickFiles),
  revealFolder: (hiveId) => ipcRenderer.invoke(IPC.revealFolder, hiveId),
  revealSoul: (beeId) => ipcRenderer.invoke(IPC.revealSoul, beeId),
  listAudit: (hiveId) => ipcRenderer.invoke(IPC.listAudit, hiveId),
  exportAudit: (hiveId) => ipcRenderer.invoke(IPC.exportAudit, hiveId),
  listSessions: (hiveId) => ipcRenderer.invoke(IPC.listSessions, hiveId),
  listSkills: (hiveId) => ipcRenderer.invoke(IPC.listSkills, hiveId),
  sendPrompt: (input) => ipcRenderer.invoke(IPC.sendPrompt, input),
  answerApproval: (approvalId, allow) =>
    ipcRenderer.invoke(IPC.answerApproval, { approvalId, allow }),
  stopSession: (threadId) => ipcRenderer.invoke(IPC.stopSession, threadId),
  clearSession: (hiveId, threadId) => ipcRenderer.invoke(IPC.clearSession, { hiveId, threadId }),
  onHivesChanged: (listener) => subscribe(IPC_EVENT.hivesChanged, listener),
  onSessionChanged: (listener) => subscribe(IPC_EVENT.sessionChanged, listener),
  getUpdate: () => ipcRenderer.invoke(IPC.getUpdate),
  checkUpdate: () => ipcRenderer.invoke(IPC.checkUpdate),
  installUpdate: () => ipcRenderer.invoke(IPC.installUpdate),
  openReleases: () => ipcRenderer.invoke(IPC.openReleases),
  onUpdateChanged: (listener) => subscribe(IPC_EVENT.updateChanged, listener),
};

contextBridge.exposeInMainWorld('alveary', api);
