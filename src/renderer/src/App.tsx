import type { Settings, Theme } from '@shared/settings';
import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Statusbar } from './components/Statusbar';
import { Topbar } from './components/Topbar';
import { AgentsView } from './features/agents/AgentsView';
import { BeesView } from './features/bees/BeesView';
import { CombView } from './features/comb/CombView';
import { ComputerView } from './features/computer/ComputerView';
import { CreateHive } from './features/hive/CreateHive';
import { HiveView } from './features/hive/HiveView';
import { NoHive } from './features/hive/NoHive';
import { ModelsView } from './features/models/ModelsView';
import { PropolisView } from './features/propolis/PropolisView';
import { QuorumView } from './features/quorum/QuorumView';
import { SearchPalette } from './features/search/SearchPalette';
import { SessionsView } from './features/sessions/SessionsView';
import { AppearanceView } from './features/settings/AppearanceView';
import { UpdatesView } from './features/settings/UpdatesView';
import { WaggleView } from './features/waggle/WaggleView';
import type { Navigate, ViewId } from './routes';
import { NoticeContext, useHives } from './useHives';
import { useMagpie } from './useMagpie';
import { useUpdate } from './useUpdate';

export function App({ initialSettings }: { initialSettings: Settings }) {
  const [place, setPlace] = useState<{ view: ViewId; itemId?: string }>({ view: 'overview' });
  const [theme, setTheme] = useState(initialSettings.theme);
  const [autoUpdate, setAutoUpdate] = useState(initialSettings.autoUpdate);
  const [activeId, setActiveId] = useState(initialSettings.activeHiveId);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const { hives, dispatch, notice, dismissNotice } = useHives();
  const magpie = useMagpie();
  const update = useUpdate();

  const hive = hives?.find((candidate) => candidate.id === activeId) ?? hives?.[0];
  const navigate: Navigate = (view, itemId) => setPlace({ view, ...(itemId ? { itemId } : {}) });

  const openHive = useCallback((hiveId: string) => {
    setActiveId(hiveId);
    setPlace({ view: 'overview' });
    void window.alveary.updateSettings({ activeHiveId: hiveId });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        // 已经有别的对话框时不再叠一层。
        if (!document.querySelector('dialog[open]')) setSearching(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function changeTheme(next: Theme) {
    const saved = await window.alveary.updateSettings({ theme: next });
    document.documentElement.dataset.theme = saved.theme;
    setTheme(saved.theme);
  }

  async function changeAutoUpdate(next: boolean) {
    setAutoUpdate((await window.alveary.updateSettings({ autoUpdate: next })).autoUpdate);
  }

  async function openSample() {
    const hiveId = await dispatch({ type: 'hive.createSample' });
    if (hiveId) openHive(hiveId);
  }

  function renderView() {
    switch (place.view) {
      case 'agents':
        return <AgentsView />;
      case 'models':
        return <ModelsView status={magpie.status} onRefresh={magpie.refresh} />;
      case 'computer':
        return <ComputerView hives={hives ?? []} />;
      case 'appearance':
        return <AppearanceView theme={theme} onChange={changeTheme} />;
      case 'updates':
        return (
          <UpdatesView
            update={update}
            hives={hives ?? []}
            automatic={autoUpdate}
            onAutomaticChange={changeAutoUpdate}
          />
        );
    }
    if (!hives) return <main className="page" aria-busy="true" />;
    if (!hive) return <NoHive onCreate={() => setCreating(true)} onOpenSample={openSample} />;

    // key 让切换蜂巢或跳到某一项时，页面从干净的状态开始。
    const props = {
      key: `${hive.id}:${place.itemId ?? ''}`,
      hive,
      dispatch,
      navigate,
      initialId: place.itemId,
    };
    switch (place.view) {
      case 'overview':
        return <HiveView {...props} key={props.key} />;
      case 'bees':
        return <BeesView {...props} key={props.key} />;
      case 'sessions':
        return <SessionsView {...props} key={props.key} />;
      case 'waggle':
        return <WaggleView {...props} key={props.key} />;
      case 'comb':
        return <CombView {...props} key={props.key} />;
      case 'quorum':
        return <QuorumView {...props} key={props.key} />;
      case 'propolis':
        return <PropolisView {...props} key={props.key} />;
    }
  }

  return (
    <NoticeContext value={notice}>
      <div className="app">
        <Topbar hiveName={hive?.name} onSearch={() => setSearching(true)} />
        {notice && (
          <div className="notice" role="alert">
            <span>{notice}</span>
            <button type="button" className="button" onClick={dismissNotice}>
              知道了
            </button>
          </div>
        )}
        <div className="app-body">
          <Sidebar
            view={place.view}
            hives={hives ?? []}
            hive={hive}
            onNavigate={navigate}
            onOpenHive={openHive}
            onCreateHive={() => setCreating(true)}
          />
          {renderView()}
        </div>
        <Statusbar
          magpie={magpie.status}
          update={update}
          onOpenModels={() => navigate('models')}
          onOpenUpdates={() => navigate('updates')}
        />
        {creating && (
          <CreateHive dispatch={dispatch} onCreated={openHive} onClose={() => setCreating(false)} />
        )}
        {searching && (
          <SearchPalette hive={hive} onNavigate={navigate} onClose={() => setSearching(false)} />
        )}
      </div>
    </NoticeContext>
  );
}
