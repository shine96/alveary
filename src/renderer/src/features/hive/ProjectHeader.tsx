import type { Hive } from '@shared/hive';
import { decisionStatus } from '@shared/quorum';
import { leadOf, TEAM_MODES, type TeamMode } from '@shared/team';
import { useState } from 'react';
import { Tabs } from '../../components/Tabs';
import { type Navigate, PROJECT_VIEWS, type ViewId } from '../../routes';
import type { Dispatch } from '../../useHives';
import { HiveSettings } from './HiveSettings';

interface ProjectHeaderProps {
  hive: Hive;
  view: ViewId;
  dispatch: Dispatch;
  navigate: Navigate;
  onEditMembers(): void;
}

export function ProjectHeader({
  hive,
  view,
  dispatch,
  navigate,
  onEditMembers,
}: ProjectHeaderProps) {
  const [editing, setEditing] = useState(false);
  const lead = leadOf(hive);
  const waiting = hive.decisions.filter((item) => decisionStatus(item) === 'waiting').length;

  return (
    <header className="pane-header">
      <div className="hive-title">
        <h1 className="ellipsis">{hive.name}</h1>
        {hive.sample && <span className="tag tag-quiet">示例数据</span>}
        {hive.paused && <span className="tag tag-quiet">已暂停</span>}
        <span className="actions push">
          <fieldset className="segmented">
            <legend className="visually-hidden">协作方式</legend>
            {(Object.keys(TEAM_MODES) as TeamMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className="segment"
                aria-pressed={hive.mode === mode}
                title={TEAM_MODES[mode].hint}
                onClick={() => void dispatch({ type: 'hive.setMode', hiveId: hive.id, mode })}
              >
                {TEAM_MODES[mode].label}
              </button>
            ))}
          </fieldset>
          {hive.mode === 'orchestrate' && lead && hive.bees.length > 1 && (
            <label className="inline-field">
              <span className="muted small">负责人</span>
              <select
                value={lead.id}
                onChange={(event) =>
                  void dispatch({
                    type: 'hive.setLead',
                    hiveId: hive.id,
                    beeId: event.target.value,
                  })
                }
              >
                {hive.bees.map((bee) => (
                  <option key={bee.id} value={bee.id}>
                    {bee.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="button"
            onClick={() =>
              void dispatch({ type: 'hive.setPaused', hiveId: hive.id, paused: !hive.paused })
            }
          >
            {hive.paused ? '继续' : '暂停'}
          </button>
          {!hive.sample && (
            <button type="button" className="button" onClick={onEditMembers}>
              选择 Bot
            </button>
          )}
          <button type="button" className="button" onClick={() => setEditing(true)}>
            项目设置
          </button>
        </span>
      </div>
      <Tabs
        label="项目页面"
        tabs={PROJECT_VIEWS.map((tab) => (tab.id === 'quorum' ? { ...tab, asking: waiting } : tab))}
        current={view}
        onSelect={navigate}
      />
      {editing && (
        <HiveSettings hive={hive} dispatch={dispatch} onClose={() => setEditing(false)} />
      )}
    </header>
  );
}
