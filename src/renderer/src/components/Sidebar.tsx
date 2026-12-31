import type { Bee, Bot, Hive } from '@shared/hive';
import { decisionStatus, isAsking } from '@shared/quorum';
import type { UpdateState } from '@shared/update';
import { statusLabel } from '../features/hive/status';
import type { Navigate, ViewId } from '../routes';
import { BeeGlyph } from './BeeGlyph';

interface SidebarProps {
  view: ViewId;
  itemId: string | undefined;
  hives: Hive[];
  hive: Hive | undefined;
  bots: Bot[];
  /** 每个 Bot 自己的对话空间。 */
  solos: Hive[];
  update: UpdateState;
  onNavigate: Navigate;
  onOpenHive(hiveId: string): void;
  onCreateHive(): void;
  onCreateBot(): void;
}

function hiveState(hive: Hive): { className: string; label: string } {
  const asking =
    hive.bees.some((bee) => bee.status === 'waiting') ||
    hive.waggle.some((message) => isAsking(message, hive.decisions)) ||
    hive.decisions.some((decision) => decisionStatus(decision) === 'waiting');
  if (asking) return { className: 'dot dot-waiting', label: '等你处理' };
  const running = !hive.paused && hive.bees.some((bee) => bee.status === 'running');
  return running
    ? { className: 'dot dot-running', label: '执行中' }
    : { className: 'dot', label: '空闲' };
}

/** Bot 可能在几个项目里，显示最需要留意的那个状态。空闲时返回 `undefined`。 */
function busyMember(hives: Hive[], botId: string): { hive: Hive; bee: Bee } | undefined {
  const all = hives.flatMap((hive) =>
    hive.bees.filter((bee) => bee.id === botId).map((bee) => ({ hive, bee })),
  );
  for (const status of ['waiting', 'running', 'failed']) {
    const found = all.find(({ bee }) => bee.status === status);
    if (found) return found;
  }
  return undefined;
}

export function Sidebar({
  view,
  itemId,
  hives,
  hive,
  bots,
  solos,
  update,
  onNavigate,
  onOpenHive,
  onCreateHive,
  onCreateBot,
}: SidebarProps) {
  const onBot = view === 'bot' || view === 'bot-detail';
  return (
    <aside className="sidebar">
      <nav className="sidebar-block" aria-label="项目">
        <div className="nav-heading">
          <h2 className="nav-title">项目</h2>
          <button type="button" className="nav-add" onClick={onCreateHive} aria-label="新建项目">
            +
          </button>
        </div>
        {hives.length === 0 && <p className="muted small nav-empty">还没有项目。</p>}
        {hives.map((candidate) => {
          const state = hiveState(candidate);
          const open = candidate === hive;
          return (
            <button
              key={candidate.id}
              type="button"
              className={open ? 'nav-item nav-open' : 'nav-item'}
              aria-current={open && !onBot ? 'page' : undefined}
              onClick={() => onOpenHive(candidate.id)}
            >
              <span className={state.className} role="img" aria-label={state.label} />
              <span className="nav-name ellipsis">{candidate.name}</span>
              <span className="muted small push nowrap">{candidate.bees.length} 个 Bot</span>
            </button>
          );
        })}
      </nav>
      <nav className="sidebar-block" aria-label="Bot">
        <div className="nav-heading">
          <h2 className="nav-title">Bot</h2>
          <button type="button" className="nav-add" onClick={onCreateBot} aria-label="新建 Bot">
            +
          </button>
        </div>
        {bots.length === 0 && <p className="muted small nav-empty">还没有 Bot。</p>}
        {bots.map((bot) => {
          const busy = busyMember([...hives, ...solos], bot.id);
          return (
            <button
              key={bot.id}
              type="button"
              className="nav-item nav-bee"
              aria-current={onBot && itemId === bot.id ? 'page' : undefined}
              title={
                busy &&
                (busy.hive.id === bot.id
                  ? busy.bee.activity
                  : `${busy.hive.name}：${busy.bee.activity}`)
              }
              onClick={() => onNavigate('bot', bot.id)}
            >
              <BeeGlyph icon={bot.icon} />
              <span className="row-main">
                <span className="nav-name ellipsis">{bot.name}</span>
                <span className="muted small ellipsis">{bot.role}</span>
              </span>
              {busy && (
                <span className={busy.bee.status === 'waiting' ? 'tag tag-ask' : 'tag'}>
                  {statusLabel(busy.hive, busy.bee)}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        {update.status === 'ready' && (
          <button type="button" className="button" onClick={() => onNavigate('updates')}>
            {update.version} 可以更新
          </button>
        )}
        <button
          type="button"
          className="nav-item"
          aria-haspopup="dialog"
          onClick={() => onNavigate('appearance')}
        >
          <span className="nav-name">设置</span>
        </button>
        <div className="slogan">
          <em lang="en">Many minds, one hive.</em>
          <span className="muted small">万智一巢，酿事成蜜。</span>
        </div>
      </div>
    </aside>
  );
}
