/** 项目页顶部的标签。 */
export const PROJECT_VIEWS = [
  { id: 'chat', en: 'Chat', zh: '对话' },
  { id: 'overview', en: 'Overview', zh: '总览' },
  { id: 'waggle', en: 'Waggle', zh: '通信' },
  { id: 'comb', en: 'Comb', zh: '记忆库' },
  { id: 'quorum', en: 'Quorum', zh: '共识' },
  { id: 'propolis', en: 'Propolis', zh: '治理' },
] as const;

/** 设置页里的分组。都在同一页上，打开其中一项会滚动到那一组。 */
export const SETTINGS_VIEWS = [
  { id: 'appearance', en: 'Appearance', zh: '外观' },
  { id: 'models', en: 'Models', zh: '模型' },
  { id: 'agents', en: 'Agents', zh: '代理' },
  { id: 'computer', en: 'Computer', zh: '本机' },
  { id: 'updates', en: 'Updates', zh: '更新' },
] as const;

export type ProjectViewId = (typeof PROJECT_VIEWS)[number]['id'];
export type SettingsViewId = (typeof SETTINGS_VIEWS)[number]['id'];
/** `bee` 是和一个 Bot 单独对话的页面。 */
export type ViewId = ProjectViewId | SettingsViewId | 'bee';

export function isSettingsView(view: ViewId): view is SettingsViewId {
  return SETTINGS_VIEWS.some((candidate) => candidate.id === view);
}

/** 打开某一页，可以顺便选中其中一项。 */
export type Navigate = (view: ViewId, itemId?: string) => void;
