import { RUNTIMES } from '@shared/agents';
import type { Hive } from '@shared/hive';
import { agreedVotes, decisionStatus } from '@shared/quorum';
import { useState } from 'react';
import type { Navigate } from '../../routes';
import type { Dispatch } from '../../useHives';
import { BeeEditor } from '../bees/BeeEditor';
import { HiveActivity } from './HiveActivity';
import { HiveCanvas } from './HiveCanvas';
import { HiveSettings } from './HiveSettings';

interface HiveViewProps {
  hive: Hive;
  dispatch: Dispatch;
  navigate: Navigate;
}

export function HiveView({ hive, dispatch, navigate }: HiveViewProps) {
  const [selectedId, setSelectedId] = useState<string>();
  const [dialog, setDialog] = useState<'add-bee' | 'settings' | null>(null);
  const closeDialog = () => setDialog(null);

  const selected = hive.bees.find((bee) => bee.id === selectedId) ?? hive.bees[0];
  const running = hive.bees.filter((bee) => bee.status === 'running').length;
  const runtime = RUNTIMES.find((candidate) => candidate.id === selected?.runtimeId);
  const open = hive.decisions.find((decision) =>
    ['voting', 'waiting'].includes(decisionStatus(decision)),
  );

  return (
    <>
      <main className="hive">
        <header className="hive-header">
          <div className="hive-title">
            <h1 className="ellipsis">{hive.name}</h1>
            <span className="tag">{hive.paused ? '已暂停' : `${running} 个 Bot 执行中`}</span>
            {hive.sample && <span className="tag tag-quiet">示例数据</span>}
            <span className="actions push">
              <button
                type="button"
                className="button"
                onClick={() =>
                  void dispatch({
                    type: 'hive.setPaused',
                    hiveId: hive.id,
                    paused: !hive.paused,
                  })
                }
              >
                {hive.paused ? '继续' : '暂停'}
              </button>
              <button type="button" className="button" onClick={() => setDialog('settings')}>
                设置
              </button>
            </span>
          </div>
          {open && open.votes.length > 0 && (
            <button
              type="button"
              className="hive-quorum"
              onClick={() => navigate('quorum', open.id)}
            >
              <span className="muted">共识</span>
              <strong>{open.title}</strong>
              <progress value={agreedVotes(open)} max={open.votes.length} aria-label="同意票数" />
              <span>
                {agreedVotes(open)} / {open.votes.length} 同意
              </span>
            </button>
          )}
        </header>
        <HiveCanvas
          hive={hive}
          selectedId={selected?.id}
          onSelect={setSelectedId}
          onAdd={() => setDialog('add-bee')}
        />
        {selected && (
          <footer className="hive-footer">
            <strong>{selected.name}</strong>
            <span className="muted ellipsis">{selected.activity}</span>
            <span className="muted push">{runtime?.name}</span>
            <button
              type="button"
              className="button"
              onClick={() => navigate('sessions', selected.id)}
            >
              打开会话
            </button>
          </footer>
        )}
      </main>
      <HiveActivity hive={hive} navigate={navigate} />
      {dialog === 'add-bee' && <BeeEditor hive={hive} dispatch={dispatch} onClose={closeDialog} />}
      {dialog === 'settings' && (
        <HiveSettings hive={hive} dispatch={dispatch} onClose={closeDialog} />
      )}
    </>
  );
}
