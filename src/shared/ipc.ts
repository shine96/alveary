import type { AgentInstall, DetectedRuntime } from './agents';
import type { AuditEntry } from './audit';
import type { Bot, Hive, HiveAction } from './hive';
import type { ModelsResult, Provider, ProviderDraft, SaveProviderResult } from './providers';
import type { PromptInput, Session, Skill } from './session';
import type { Settings } from './settings';
import type { UpdateState } from './update';

export const IPC = {
  detectAgents: 'agents:detect',
  listInstalls: 'agents:installs',
  installAgent: 'agents:install',
  cancelInstall: 'agents:cancel-install',
  listProviders: 'providers:list',
  saveProvider: 'providers:save',
  removeProvider: 'providers:remove',
  fetchModels: 'providers:fetch-models',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
  loadHives: 'hives:load',
  dispatch: 'hives:dispatch',
  pickFolder: 'hives:pick-folder',
  pickFiles: 'sessions:pick-files',
  revealFolder: 'hives:reveal-folder',
  revealSoul: 'hives:reveal-soul',
  listAudit: 'audit:list',
  exportAudit: 'audit:export',
  listSessions: 'sessions:list',
  listSkills: 'sessions:skills',
  sendPrompt: 'sessions:send',
  answerApproval: 'sessions:answer',
  stopSession: 'sessions:stop',
  clearSession: 'sessions:clear',
  getUpdate: 'update:get',
  checkUpdate: 'update:check',
  installUpdate: 'update:install',
  openReleases: 'update:open-releases',
} as const;

/** 主进程主动推给界面的消息。 */
export const IPC_EVENT = {
  hivesChanged: 'hives:changed',
  sessionChanged: 'sessions:changed',
  updateChanged: 'update:changed',
  installsChanged: 'agents:installs-changed',
} as const;

export interface HivesSnapshot {
  hives: Hive[];
  bots: Bot[];
  /** 每个 Bot 自己的对话空间，不属于任何项目，不出现在项目列表里。 */
  solos: Hive[];
  /** 数据文件损坏时，原文件改名保存到了这里。 */
  corruptBackup?: string;
}

/** 失败原因是给用户看的中文，不是异常堆栈。 */
export type DispatchResult =
  ({ ok: true; id: string } & HivesSnapshot) | { ok: false; message: string };

/** preload 暴露给界面的全部能力，也就是 `window.alveary`。 */
export interface AlvearyApi {
  platform: string;
  detectAgents(): Promise<DetectedRuntime[]>;
  listInstalls(): Promise<AgentInstall[]>;
  /** 运行这个代理的官方安装命令。装完或失败后才返回，进度通过 `onInstallsChanged` 推送。 */
  installAgent(id: string): Promise<void>;
  cancelInstall(id: string): Promise<void>;
  onInstallsChanged(listener: (installs: AgentInstall[]) => void): () => void;
  /** 不含密钥。密钥只能写入，不能读回来。 */
  listProviders(): Promise<Provider[]>;
  saveProvider(draft: ProviderDraft): Promise<SaveProviderResult>;
  removeProvider(id: string): Promise<SaveProviderResult>;
  /** 用还没保存的内容连接一次，读取能用的模型。 */
  fetchModels(draft: ProviderDraft): Promise<ModelsResult>;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  loadHives(): Promise<HivesSnapshot>;
  dispatch(action: HiveAction): Promise<DispatchResult>;
  /** 用户取消时返回 `null`。 */
  pickFolder(): Promise<string | null>;
  /** 选择要附在消息里的文件，返回完整路径。用户取消时是空的。 */
  pickFiles(): Promise<string[]>;
  /** 项目的文件夹，或 Bot 自己的工作文件夹。 */
  revealFolder(hiveId: string): Promise<void>;
  /** 在访达或资源管理器里显示这个 Bot 的 SOUL.md。 */
  revealSoul(beeId: string): Promise<void>;
  /** 最近的记录在前。 */
  listAudit(hiveId: string): Promise<AuditEntry[]>;
  /** 返回是否真的保存了文件。 */
  exportAudit(hiveId: string): Promise<boolean>;
  listSessions(hiveId: string): Promise<Session[]>;
  /** 项目文件夹和用户主目录里的 skill。 */
  listSkills(hiveId: string): Promise<Skill[]>;
  /** 返回 `null` 表示已经开始，否则是没能开始的原因。 */
  sendPrompt(input: PromptInput): Promise<string | null>;
  answerApproval(approvalId: string, allow: boolean): Promise<void>;
  stopSession(threadId: string): Promise<void>;
  /** 清空一段对话，不能恢复。返回 `null` 表示已经清空，否则是原因。 */
  clearSession(hiveId: string, threadId: string): Promise<string | null>;
  /** 返回取消订阅的函数。 */
  onHivesChanged(listener: (snapshot: HivesSnapshot) => void): () => void;
  onSessionChanged(listener: (session: Session) => void): () => void;
  getUpdate(): Promise<UpdateState>;
  /** 有新版本时会接着下载，进度通过 `onUpdateChanged` 推送。 */
  checkUpdate(): Promise<void>;
  /** 安装已经下载好的版本，并重新打开应用。 */
  installUpdate(): Promise<void>;
  openReleases(): Promise<void>;
  onUpdateChanged(listener: (state: UpdateState) => void): () => void;
}
