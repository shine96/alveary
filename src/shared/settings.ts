export const THEMES = ['paper', 'cool', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface Settings {
  theme: Theme;
  /** 上次打开的蜂巢。 */
  activeHiveId?: string;
}

export const DEFAULT_SETTINGS: Settings = { theme: 'paper' };

/** 把任意输入整理成合法设置。来自磁盘或 IPC 的数据都要先过这里。 */
export function parseSettings(input: unknown): Settings {
  const { theme, activeHiveId } = (input ?? {}) as Record<string, unknown>;
  return {
    theme: THEMES.find((candidate) => candidate === theme) ?? DEFAULT_SETTINGS.theme,
    ...(typeof activeHiveId === 'string' ? { activeHiveId } : {}),
  };
}
