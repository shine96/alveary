import type { Hive } from '@shared/hive';
import type { Settings, Theme } from '@shared/settings';
import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Statusbar } from './components/Statusbar';
import { Tabs } from './components/Tabs';
import { Topbar } from './components/Topbar';
import { AgentsView } from './features/agents/AgentsView';
import { BeeEditor } from './features/bees/BeeEditor';
import { BeeHeader } from './features/bees/BeeHeader';
import { CombView } from './features/comb/CombView';
import { ComputerView } from './features/computer/ComputerView';
import { CreateHive } from './features/hive/CreateHive';
import { HiveView } from './features/hive/HiveView';
import { NoHive } from './features/hive/NoHive';
import { ProjectHeader } from './features/hive/ProjectHeader';
import { ModelsView } from './features/models/ModelsView';
import { PropolisView } from './features/propolis/PropolisView';
import { QuorumView } from './features/quorum/QuorumView';
import { SearchPalette } from './features/search/SearchPalette';
import { ChatView } from './features/sessions/ChatView';
import { AppearanceView } from './features/settings/AppearanceView';
import { UpdatesView } from './features/settings/UpdatesView';
import { WaggleView } from './features/waggle/WaggleView';
import { isSettingsView, type Navigate, SETTINGS_VIEWS, type ViewId } from './routes';
import { NoticeContext, useHives } from './useHives';
import { useMagpie } from './useMagpie';
import { useSessions } from './useSessions';
import { useUpdate } from './useUpdate';

export function App({ initialSettings }: { initialSettings: Settings }) {
  const [place, setPlace] = useState<{ view: ViewId; itemId?: string }>({ view: 'chat' });
  const [theme, setTheme] = useState(initialSettings.theme);
  const [autoUpdate, setAutoUpdate] = useState(initialSettings.autoUpdate);
  const [activeId, setActiveId] = useState(initialSettings.activeHiveId);
  const [creating, setCreating] = useState(false);
  const [addingBee, setAddingBee] = useState(false);
  const [searching, setSearching] = useState(false);
  const { hives, dispatch, notice, dismissNotice } = useHives();
  const magpie = useMagpie();
  const update = useUpdate();

  const hive = hives?.find((candidate) => candidate.id === activeId) ?? hives?.[0];
  const sessions = useSessions(hive?.id);
  const navigate: Navigate = (view, itemId) => setPlace({ view, ...(itemId ? { itemId } : {}) });

  const openHive = useCallback((hiveId: string) => {
    setActiveId(hiveId);
    setPlace({ view: 'chat' });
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

  function renderSettings() {
    switch (place.view) {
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
      default:
        return <AgentsView />;
    }
  }

  function renderProject(current: Hive) {
    // key 让切换项目或跳到某一项时，页面从干净的状态开始。
    const key = `${current.id}:${place.itemId ?? ''}`;
    const props = { hive: current, dispatch, navigate, initialId: place.itemId };
    switch (place.view) {
      case 'overview':
        return (
          <HiveView
            key={key}
            hive={current}
            navigate={navigate}
            onAddBee={() => setAddingBee(true)}
          />
        );
      case 'waggle':
        return <WaggleView key={key} {...props} />;
      case 'comb':
        return <CombView key={key} {...props} />;
      case 'quorum':
        return <QuorumView key={key} {...props} />;
      case 'propolis':
        return <PropolisView key={key} {...props} />;
      default:
        return (
          <ChatView
            hive={current}
            sessions={sessions}
            magpie={magpie.status}
            onAddBee={() => setAddingBee(true)}
          />
        );
    }
  }

  function renderPane() {
    if (isSettingsView(place.view)) {
      return (
        <div className="pane">
          <header className="pane-header">
            <h1>设置</h1>
            <Tabs label="设置页面" tabs={SETTINGS_VIEWS} current={place.view} onSelect={navigate} />
          </header>
          <div className="pane-body">{renderSettings()}</div>
        </div>
      );
    }
    if (!hives) return <main className="page" aria-busy="true" />;
    if (!hive) return <NoHive onCreate={() => setCreating(true)} onOpenSample={openSample} />;

    const bee = place.view === 'bee' ? hive.bees.find((one) => one.id === place.itemId) : undefined;
    if (bee) {
      return (
        <div className="pane">
          <BeeHeader key={bee.id} hive={hive} bee={bee} dispatch={dispatch} />
          <div className="pane-body">
            <ChatView
              hive={hive}
              bee={bee}
              sessions={sessions}
              magpie={magpie.status}
              onAddBee={() => setAddingBee(true)}
            />
          </div>
        </div>
      );
    }
    // Bot 被移除后，回到项目的对话。
    const view = place.view === 'bee' ? 'chat' : place.view;
    return (
      <div className="pane">
        <ProjectHeader
          key={hive.id}
          hive={hive}
          view={view}
          dispatch={dispatch}
          navigate={navigate}
        />
        <div className="pane-body">{renderProject(hive)}</div>
      </div>
    );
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
            itemId={place.itemId}
            hives={hives ?? []}
            hive={hive}
            onNavigate={navigate}
            onOpenHive={openHive}
            onCreateHive={() => setCreating(true)}
            onAddBee={() => setAddingBee(true)}
          />
          {renderPane()}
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
        {addingBee && hive && (
          <BeeEditor hive={hive} dispatch={dispatch} onClose={() => setAddingBee(false)} />
        )}
        {searching && (
          <SearchPalette hive={hive} onNavigate={navigate} onClose={() => setSearching(false)} />
        )}
      </div>
    </NoticeContext>
  );
}
