import type { Hive } from '@shared/hive';
import { decisionStatus, isAsking } from '@shared/quorum';
import type { UpdateState } from '@shared/update';
import { statusLabel } from '../features/hive/status';
import type { Navigate, ViewId } from '../routes';
import { isSettingsView } from '../routes';
import { BeeGlyph } from './BeeGlyph';

interface SidebarProps {
  view: ViewId;
  itemId: string | undefined;
  hives: Hive[];
  hive: Hive | undefined;
  update: UpdateState;
  onNavigate: Navigate;
  onOpenHive(hiveId: string): void;
  onCreateHive(): void;
  onAddBee(): void;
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

export function Sidebar({
  view,
  itemId,
  hives,
  hive,
  update,
  onNavigate,
  onOpenHive,
  onCreateHive,
  onAddBee,
}: SidebarProps) {
  const inSettings = isSettingsView(view);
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
              aria-current={open && view !== 'bee' && !inSettings ? 'page' : undefined}
              onClick={() => onOpenHive(candidate.id)}
            >
              <span className={state.className} role="img" aria-label={state.label} />
              <span className="nav-name ellipsis">{candidate.name}</span>
              <span className="muted small push nowrap">{candidate.bees.length} 个 Bot</span>
            </button>
          );
        })}
      </nav>
      {hive && (
        <nav className="sidebar-block" aria-label={`${hive.name} 的 Bot`}>
          <div className="nav-heading">
            <h2 className="nav-title">Bot</h2>
            <button type="button" className="nav-add" onClick={onAddBee} aria-label="新建 Bot">
              +
            </button>
          </div>
          {hive.bees.length === 0 && <p className="muted small nav-empty">这个项目还没有 Bot。</p>}
          {hive.bees.map((bee) => (
            <button
              key={bee.id}
              type="button"
              className="nav-item nav-bee"
              aria-current={view === 'bee' && itemId === bee.id ? 'page' : undefined}
              title={bee.activity}
              onClick={() => onNavigate('bee', bee.id)}
            >
              <BeeGlyph icon={bee.icon} />
              <span className="row-main">
                <span className="nav-name ellipsis">{bee.name}</span>
                <span className="muted small ellipsis">{bee.role}</span>
              </span>
              {bee.status !== 'idle' && (
                <span className={bee.status === 'waiting' ? 'tag tag-ask' : 'tag'}>
                  {statusLabel(hive, bee)}
                </span>
              )}
            </button>
          ))}
        </nav>
      )}
      {!hive && (
        <section className="sidebar-block">
          <div className="nav-heading">
            <h2 className="nav-title">Bot</h2>
          </div>
          <p className="muted small nav-empty">先新建项目，再新建 Bot。</p>
        </section>
      )}
      <div className="sidebar-foot">
        {update.status === 'ready' && (
          <button type="button" className="button" onClick={() => onNavigate('updates')}>
            {update.version} 可以更新
          </button>
        )}
        <button
          type="button"
          className="nav-item"
          aria-current={inSettings ? 'page' : undefined}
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
