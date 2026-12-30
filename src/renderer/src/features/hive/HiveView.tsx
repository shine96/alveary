import { RUNTIMES } from '@shared/agents';
import type { Hive } from '@shared/hive';
import { agreedVotes, decisionStatus } from '@shared/quorum';
import { useState } from 'react';
import type { Navigate } from '../../routes';
import { HiveActivity } from './HiveActivity';
import { HiveCanvas } from './HiveCanvas';

interface HiveViewProps {
  hive: Hive;
  navigate: Navigate;
  onAddBee(): void;
}

export function HiveView({ hive, navigate, onAddBee }: HiveViewProps) {
  const [selectedId, setSelectedId] = useState<string>();
  const selected = hive.bees.find((bee) => bee.id === selectedId) ?? hive.bees[0];
  const runtime = RUNTIMES.find((candidate) => candidate.id === selected?.runtimeId);
  const open = hive.decisions.find((decision) =>
    ['voting', 'waiting'].includes(decisionStatus(decision)),
  );

  return (
    <>
      <main className="hive">
        {open && open.votes.length > 0 && (
          <button type="button" className="hive-quorum" onClick={() => navigate('quorum', open.id)}>
            <span className="muted">共识</span>
            <strong>{open.title}</strong>
            <progress value={agreedVotes(open)} max={open.votes.length} aria-label="同意票数" />
            <span>
              {agreedVotes(open)} / {open.votes.length} 同意
            </span>
          </button>
        )}
        <HiveCanvas
          hive={hive}
          selectedId={selected?.id}
          onSelect={setSelectedId}
          onAdd={onAddBee}
        />
        {selected && (
          <footer className="hive-footer">
            <strong>{selected.name}</strong>
            <span className="muted ellipsis">{selected.activity}</span>
            <span className="muted push">{runtime?.name}</span>
            <button type="button" className="button" onClick={() => navigate('bee', selected.id)}>
              和它对话
            </button>
          </footer>
        )}
      </main>
      <HiveActivity hive={hive} navigate={navigate} />
    </>
  );
}
