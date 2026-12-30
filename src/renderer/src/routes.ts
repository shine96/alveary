export const HIVE_VIEWS = [
  { id: 'overview', en: 'Overview', zh: '总览' },
  { id: 'bees', en: 'Bees', zh: 'Bot' },
  { id: 'sessions', en: 'Sessions', zh: '会话' },
  { id: 'waggle', en: 'Waggle', zh: '通信' },
  { id: 'comb', en: 'Comb', zh: '记忆库' },
  { id: 'quorum', en: 'Quorum', zh: '共识' },
  { id: 'propolis', en: 'Propolis', zh: '治理' },
] as const;

export const SETTINGS_VIEWS = [
  { id: 'agents', en: 'Agents', zh: '代理' },
  { id: 'models', en: 'Models', zh: '模型' },
  { id: 'computer', en: 'Computer', zh: '本机' },
  { id: 'appearance', en: 'Appearance', zh: '外观' },
  { id: 'updates', en: 'Updates', zh: '更新' },
] as const;

export type HiveViewId = (typeof HIVE_VIEWS)[number]['id'];
export type ViewId = HiveViewId | (typeof SETTINGS_VIEWS)[number]['id'];

/** 打开某一页，可以顺便选中其中一项。 */
export type Navigate = (view: ViewId, itemId?: string) => void;
