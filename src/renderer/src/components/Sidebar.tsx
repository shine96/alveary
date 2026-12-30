import type { Hive } from '@shared/hive';
import { decisionStatus, isAsking } from '@shared/quorum';
import { HIVE_VIEWS, type Navigate, SETTINGS_VIEWS, type ViewId } from '../routes';

interface SidebarProps {
  view: ViewId;
  hives: Hive[];
  hive: Hive | undefined;
  onNavigate: Navigate;
  onOpenHive(hiveId: string): void;
  onCreateHive(): void;
}

interface Count {
  value: number;
  asking?: boolean;
}

function countsOf(hive: Hive): Partial<Record<ViewId, Count>> {
  return {
    bees: { value: hive.bees.length },
    waggle: { value: hive.waggle.length },
    comb: { value: hive.memories.length },
    quorum: {
      value: hive.decisions.filter((decision) => decisionStatus(decision) === 'waiting').length,
      asking: true,
    },
  };
}

function hiveState(hive: Hive): { className: string; label: string } {
  const asking =
    hive.waggle.some((message) => isAsking(message, hive.decisions)) ||
    hive.decisions.some((decision) => decisionStatus(decision) === 'waiting');
  if (asking) return { className: 'dot dot-waiting', label: '等你处理' };
  const running = !hive.paused && hive.bees.some((bee) => bee.status === 'running');
  return running
    ? { className: 'dot dot-running', label: '执行中' }
    : { className: 'dot', label: '空闲' };
}

export function Sidebar({ view, hives, hive, onNavigate, onOpenHive, onCreateHive }: SidebarProps) {
  const counts = hive ? countsOf(hive) : {};
  return (
    <aside className="sidebar">
      <nav aria-label="蜂巢">
        <div className="nav-heading">
          <h2 className="nav-title">Hives 蜂巢</h2>
          <button type="button" className="nav-add" onClick={onCreateHive} aria-label="新建蜂巢">
            +
          </button>
        </div>
        {hives.map((candidate) => {
          const state = hiveState(candidate);
          return (
            <button
              key={candidate.id}
              type="button"
              className="nav-item nav-hive"
              aria-current={candidate.id === hive?.id ? 'true' : undefined}
              onClick={() => onOpenHive(candidate.id)}
            >
              <span className={state.className} role="img" aria-label={state.label} />
              <span className="nav-name ellipsis">{candidate.name}</span>
              <span className="muted small push">{candidate.bees.length}</span>
            </button>
          );
        })}
      </nav>
      {[
        { title: '蜂巢视图', views: HIVE_VIEWS },
        { title: '设置', views: SETTINGS_VIEWS },
      ].map((group) => (
        <nav key={group.title} aria-label={group.title}>
          <h2 className="nav-title">{group.title}</h2>
          {group.views.map((item) => {
            const count = counts[item.id];
            return (
              <button
                key={item.id}
                type="button"
                className="nav-item"
                aria-current={item.id === view ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <span className="nav-name">{item.en}</span>
                <span className="muted small">{item.zh}</span>
                {!!count?.value && (
                  <span className={`tag push ${count.asking ? 'tag-ask' : 'tag-quiet'}`}>
                    {count.value}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      ))}
      <div className="slogan">
        <em lang="en">Many minds, one hive.</em>
        <span className="muted small">万智一巢，酿事成蜜。</span>
      </div>
    </aside>
  );
}
