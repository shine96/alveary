/** 项目页顶部的标签。 */
export const PROJECT_VIEWS = [
  { id: 'chat', en: 'Chat', zh: '对话' },
  { id: 'overview', en: 'Overview', zh: '总览' },
  { id: 'waggle', en: 'Waggle', zh: '通信' },
  { id: 'comb', en: 'Comb', zh: '记忆库' },
  { id: 'quorum', en: 'Quorum', zh: '共识' },
  { id: 'propolis', en: 'Propolis', zh: '治理' },
] as const;

/** 设置弹窗左侧的分组。 */
export const SETTINGS_VIEWS = [
  { id: 'appearance', en: 'Appearance', zh: '外观' },
  { id: 'models', en: 'Models', zh: '模型' },
  { id: 'agents', en: 'Agents', zh: '代理' },
  { id: 'computer', en: 'Computer', zh: '本机' },
  { id: 'updates', en: 'Updates', zh: '更新' },
] as const;

export type ProjectViewId = (typeof PROJECT_VIEWS)[number]['id'];
export type SettingsViewId = (typeof SETTINGS_VIEWS)[number]['id'];
/** 一个 Bot 顶部的标签。 */
export const BOT_VIEWS = [
  { id: 'bot', en: 'Chat', zh: '对话' },
  { id: 'bot-detail', en: 'Profile', zh: '详情' },
] as const;

export type BotViewId = (typeof BOT_VIEWS)[number]['id'];
/** `bot` 是直接和 Bot 对话，`bee` 是在项目里和它单独对话。 */
export type ViewId = ProjectViewId | SettingsViewId | BotViewId | 'bee';

export function isSettingsView(view: ViewId): view is SettingsViewId {
  return SETTINGS_VIEWS.some((candidate) => candidate.id === view);
}

/** 打开某一页，可以顺便选中其中一项。 */
export type Navigate = (view: ViewId, itemId?: string) => void;
