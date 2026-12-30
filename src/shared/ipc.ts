import type { DetectedRuntime } from './agents';
import type { MagpieStatus } from './magpie';
import type { Settings } from './settings';

export const IPC = {
  detectAgents: 'agents:detect',
  magpieStatus: 'magpie:status',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
} as const;

/** preload 暴露给界面的全部能力，也就是 `window.alveary`。 */
export interface AlvearyApi {
  platform: string;
  detectAgents(): Promise<DetectedRuntime[]>;
  magpieStatus(): Promise<MagpieStatus>;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
}
