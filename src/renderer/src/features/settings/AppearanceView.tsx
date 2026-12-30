import { THEMES, type Theme } from '@shared/settings';

const THEME_LABEL: Record<Theme, string> = { paper: '暖白纸感', cool: '冷灰', dark: '深色' };

interface AppearanceViewProps {
  theme: Theme;
  onChange(theme: Theme): Promise<void>;
}

export function AppearanceView({ theme, onChange }: AppearanceViewProps) {
  return (
    <main className="page">
      <h1>
        Appearance <small>外观</small>
      </h1>
      <fieldset className="themes">
        <legend>主题</legend>
        {THEMES.map((candidate) => (
          <label key={candidate} className="theme" data-theme={candidate}>
            <input
              type="radio"
              name="theme"
              checked={candidate === theme}
              onChange={() => void onChange(candidate)}
            />
            <span className="theme-swatches" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {THEME_LABEL[candidate]}
          </label>
        ))}
      </fieldset>
    </main>
  );
}
