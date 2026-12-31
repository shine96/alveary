import type { Hive } from '@shared/hive';
import type { Settings, Theme } from '@shared/settings';
import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { BeeHeader } from './features/bees/BeeHeader';
import { BotHeader } from './features/bees/BotHeader';
import { BotView } from './features/bees/BotView';
import { CreateBot } from './features/bees/CreateBot';
import { CombView } from './features/comb/CombView';
import { CreateHive } from './features/hive/CreateHive';
import { HiveView } from './features/hive/HiveView';
import { MembersEditor } from './features/hive/MembersEditor';
import { NoHive } from './features/hive/NoHive';
import { ProjectHeader } from './features/hive/ProjectHeader';
import { PropolisView } from './features/propolis/PropolisView';
import { QuorumView } from './features/quorum/QuorumView';
import { SearchPalette } from './features/search/SearchPalette';
import { ChatView } from './features/sessions/ChatView';
import { SettingsDialog } from './features/settings/SettingsDialog';
import { WaggleView } from './features/waggle/WaggleView';
import {
  type BotViewId,
  isSettingsView,
  type Navigate,
  type ProjectViewId,
  type SettingsViewId,
} from './routes';
import { NoticeContext, useHives } from './useHives';
import { useProviders } from './useProviders';
import { useSessions } from './useSessions';
import { useUpdate } from './useUpdate';

export function App({ initialSettings }: { initialSettings: Settings }) {
  const [place, setPlace] = useState<{ view: ProjectViewId | BotViewId | 'bee'; itemId?: string }>({
    view: 'chat',
  });
  const [settingsGroup, setSettingsGroup] = useState<SettingsViewId | null>(null);
  const [theme, setTheme] = useState(initialSettings.theme);
  const [autoUpdate, setAutoUpdate] = useState(initialSettings.autoUpdate);
  const [activeId, setActiveId] = useState(initialSettings.activeHiveId);
  const [creating, setCreating] = useState(false);
  /** 新建的 Bot 加入哪个项目，`null` 表示不加入。 */
  const [creatingBot, setCreatingBot] = useState<{ hiveId: string | null } | null>(null);
  const [choosingBots, setChoosingBots] = useState(false);
  const [searching, setSearching] = useState(false);
  const { hives, bots, solos, dispatch, notice, dismissNotice } = useHives();
  const providers = useProviders();
  const update = useUpdate();

  const hive = hives?.find((candidate) => candidate.id === activeId) ?? hives?.[0];
  const onBot = place.view === 'bot' || place.view === 'bot-detail';
  const bot = onBot ? bots.find((one) => one.id === place.itemId) : undefined;
  const sessions = useSessions(bot ? bot.id : hive?.id);
  const navigate: Navigate = (view, itemId) => {
    if (isSettingsView(view)) setSettingsGroup(view);
    else setPlace({ view, ...(itemId ? { itemId } : {}) });
  };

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

  /** 一个 Bot 都没有时没什么可选，直接新建。 */
  function editMembers() {
    if (hive && bots.length === 0) setCreatingBot({ hiveId: hive.id });
    else setChoosingBots(true);
  }

  async function botCreated(botId: string) {
    const target = hives?.find((candidate) => candidate.id === creatingBot?.hiveId);
    if (!target) return navigate('bot', botId);
    const beeIds = [...target.bees.map((bee) => bee.id), botId];
    await dispatch({ type: 'hive.setBees', hiveId: target.id, beeIds });
  }

  function renderProject(current: Hive) {
    // key 让切换项目或跳到某一项时，页面从干净的状态开始。
    const key = `${current.id}:${place.itemId ?? ''}`;
    const props = { hive: current, dispatch, navigate, initialId: place.itemId };
    switch (place.view) {
      case 'overview':
        return <HiveView key={key} hive={current} navigate={navigate} onAddBee={editMembers} />;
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
            providers={providers.list ?? []}
            onAddBee={editMembers}
          />
        );
    }
  }

  function renderPane() {
    const solo = solos.find((one) => one.id === bot?.id);
    if (hives && bot && solo) {
      return (
        <div className="pane">
          <BotHeader
            bot={bot}
            view={place.view === 'bot-detail' ? 'bot-detail' : 'bot'}
            navigate={navigate}
          />
          <div className="pane-body">
            {place.view === 'bot-detail' ? (
              <BotView
                key={bot.id}
                bot={bot}
                hives={hives}
                providers={providers.list ?? []}
                dispatch={dispatch}
                onChat={(hiveId) => {
                  openHive(hiveId);
                  navigate('bee', bot.id);
                }}
              />
            ) : (
              <ChatView
                hive={solo}
                bee={solo.bees[0]}
                sessions={sessions}
                providers={providers.list ?? []}
              />
            )}
          </div>
        </div>
      );
    }
    if (!hives) return <main className="page" aria-busy="true" />;
    if (!hive)
      return (
        <NoHive
          onCreate={() => setCreating(true)}
          onCreateBot={() => setCreatingBot({ hiveId: null })}
        />
      );

    const bee = place.view === 'bee' ? hive.bees.find((one) => one.id === place.itemId) : undefined;
    if (bee) {
      return (
        <div className="pane">
          <BeeHeader hive={hive} bee={bee} navigate={navigate} />
          <div className="pane-body">
            <ChatView hive={hive} bee={bee} sessions={sessions} providers={providers.list ?? []} />
          </div>
        </div>
      );
    }
    // Bot 被删除或移出后，回到项目的对话。
    const view = place.view === 'bee' || onBot ? 'chat' : place.view;
    return (
      <div className="pane">
        <ProjectHeader
          key={hive.id}
          hive={hive}
          view={view}
          dispatch={dispatch}
          navigate={navigate}
          onEditMembers={editMembers}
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
            bots={bots}
            solos={solos}
            update={update}
            onNavigate={navigate}
            onOpenHive={openHive}
            onCreateHive={() => setCreating(true)}
            onCreateBot={() => setCreatingBot({ hiveId: null })}
          />
          {renderPane()}
        </div>
        {creating && (
          <CreateHive dispatch={dispatch} onCreated={openHive} onClose={() => setCreating(false)} />
        )}
        {choosingBots && hive && !creatingBot && (
          <MembersEditor
            hive={hive}
            bots={bots}
            dispatch={dispatch}
            onCreateBot={() => {
              setChoosingBots(false);
              setCreatingBot({ hiveId: hive.id });
            }}
            onClose={() => setChoosingBots(false)}
          />
        )}
        {creatingBot && (
          <CreateBot
            dispatch={dispatch}
            onCreated={botCreated}
            onClose={() => setCreatingBot(null)}
          />
        )}
        {settingsGroup && (
          <SettingsDialog
            group={settingsGroup}
            onGroupChange={setSettingsGroup}
            onClose={() => setSettingsGroup(null)}
            hives={[...(hives ?? []), ...solos]}
            providers={providers}
            update={update}
            theme={theme}
            onThemeChange={changeTheme}
            autoUpdate={autoUpdate}
            onAutoUpdateChange={changeAutoUpdate}
          />
        )}
        {searching && (
          <SearchPalette
            hive={hive}
            bots={bots}
            onNavigate={navigate}
            onClose={() => setSearching(false)}
          />
        )}
      </div>
    </NoticeContext>
  );
}
