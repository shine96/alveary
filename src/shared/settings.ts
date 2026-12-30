export const THEMES = ['paper', 'cool', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface Settings {
  theme: Theme;
}

export const DEFAULT_SETTINGS: Settings = { theme: 'paper' };

/** 把任意输入整理成合法设置。来自磁盘或 IPC 的数据都要先过这里。 */
export function parseSettings(input: unknown): Settings {
  const theme = (input as { theme?: unknown } | null | undefined)?.theme;
  return {
    theme: THEMES.find((candidate) => candidate === theme) ?? DEFAULT_SETTINGS.theme,
  };
}
