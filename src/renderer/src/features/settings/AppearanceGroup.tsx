import { THEMES, type Theme } from '@shared/settings';
import { SettingsGroup } from '../../components/SettingsGroup';

const THEME_LABEL: Record<Theme, string> = { paper: '暖白纸感', cool: '冷灰', dark: '深色' };

interface AppearanceGroupProps {
  theme: Theme;
  onChange(theme: Theme): Promise<void>;
}

export function AppearanceGroup({ theme, onChange }: AppearanceGroupProps) {
  return (
    <SettingsGroup id="appearance" title="外观">
      {THEMES.map((candidate) => (
        <label key={candidate} className="rule">
          <span className="runtime">
            <span className="theme-swatches" data-theme={candidate} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <strong>{THEME_LABEL[candidate]}</strong>
          </span>
          <input
            type="radio"
            name="theme"
            checked={candidate === theme}
            onChange={() => void onChange(candidate)}
          />
        </label>
      ))}
    </SettingsGroup>
  );
}
