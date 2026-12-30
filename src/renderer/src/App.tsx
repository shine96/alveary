import type { Hive } from '@shared/hive';
import type { Theme } from '@shared/settings';
import { useState } from 'react';
import { ComingSoon } from './components/ComingSoon';
import { Sidebar } from './components/Sidebar';
import { Statusbar } from './components/Statusbar';
import { Topbar } from './components/Topbar';
import { AgentsView } from './features/agents/AgentsView';
import { HiveView } from './features/hive/HiveView';
import { SAMPLE_HIVE } from './features/hive/sample';
import { ModelsView } from './features/models/ModelsView';
import { AppearanceView } from './features/settings/AppearanceView';
import type { ViewId } from './routes';
import { useMagpie } from './useMagpie';

export function App({ initialTheme }: { initialTheme: Theme }) {
  const [view, setView] = useState<ViewId>('overview');
  const [theme, setTheme] = useState(initialTheme);
  const [hive, setHive] = useState<Hive | null>(null);
  const magpie = useMagpie();

  async function changeTheme(next: Theme) {
    const saved = await window.alveary.updateSettings({ theme: next });
    document.documentElement.dataset.theme = saved.theme;
    setTheme(saved.theme);
  }

  function renderView() {
    switch (view) {
      case 'overview':
        return (
          <HiveView
            hive={hive}
            onOpenSample={() => setHive(SAMPLE_HIVE)}
            onClose={() => setHive(null)}
          />
        );
      case 'agents':
        return <AgentsView />;
      case 'models':
        return <ModelsView status={magpie.status} onRefresh={magpie.refresh} />;
      case 'appearance':
        return <AppearanceView theme={theme} onChange={changeTheme} />;
      default:
        return <ComingSoon view={view} />;
    }
  }

  return (
    <div className="app">
      <Topbar hiveName={hive?.name} />
      <div className="app-body">
        <Sidebar view={view} hive={hive} onNavigate={setView} />
        {renderView()}
      </div>
      <Statusbar magpie={magpie.status} onOpenModels={() => setView('models')} />
    </div>
  );
}
