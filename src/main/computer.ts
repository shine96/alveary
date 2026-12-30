import { type ComputerPermissions, PRIVACY_PANES, type PrivacyPane } from '@shared/computer';
import { shell, systemPreferences } from 'electron';

const PANE_URL: Record<PrivacyPane, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
};

/** 只读取状态，不弹出系统授权请求。 */
export function getPermissions(): ComputerPermissions {
  if (process.platform !== 'darwin') return null;
  return {
    screen: systemPreferences.getMediaAccessStatus('screen') === 'granted',
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  };
}

export async function openPrivacyPane(input: unknown): Promise<void> {
  const pane = PRIVACY_PANES.find((candidate) => candidate === input);
  if (pane && process.platform === 'darwin') await shell.openExternal(PANE_URL[pane]);
}
