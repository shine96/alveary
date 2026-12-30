export const PRIVACY_PANES = ['screen', 'accessibility'] as const;
export type PrivacyPane = (typeof PRIVACY_PANES)[number];

/** macOS 以外的系统没有这两项授权，返回 `null`。 */
export type ComputerPermissions = Record<PrivacyPane, boolean> | null;
