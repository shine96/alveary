import type { Hive } from '@shared/hive';
import { HIVE_VIEWS, SETTINGS_VIEWS, type ViewId } from '../routes';

interface SidebarProps {
  view: ViewId;
  hive: Hive | null;
  onNavigate(view: ViewId): void;
}

export function Sidebar({ view, hive, onNavigate }: SidebarProps) {
  const counts: Partial<Record<ViewId, number>> = hive
    ? { bees: hive.bees.length, waggle: hive.waggle.length }
    : {};

  return (
    <aside className="sidebar">
      {[
        { title: '蜂巢视图', views: HIVE_VIEWS },
        { title: '设置', views: SETTINGS_VIEWS },
      ].map((group) => (
        <nav key={group.title} aria-label={group.title}>
          <h2 className="nav-title">{group.title}</h2>
          {group.views.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-item"
              aria-current={item.id === view ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <span className="nav-name">{item.en}</span>
              <span className="muted small">{item.zh}</span>
              {counts[item.id] !== undefined && (
                <span className="tag tag-quiet nav-count">{counts[item.id]}</span>
              )}
            </button>
          ))}
        </nav>
      ))}
      <div className="slogan">
        <em lang="en">Many minds, one hive.</em>
        <span className="muted small">万智一巢，酿事成蜜。</span>
      </div>
    </aside>
  );
}
