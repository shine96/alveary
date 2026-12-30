import { RUNTIMES } from '@shared/agents';
import type { Hive } from '@shared/hive';
import { useState } from 'react';
import { HiveActivity } from './HiveActivity';
import { HiveCanvas } from './HiveCanvas';

interface HiveViewProps {
  hive: Hive | null;
  onOpenSample(): void;
  onClose(): void;
}

export function HiveView({ hive, onOpenSample, onClose }: HiveViewProps) {
  const [selectedId, setSelectedId] = useState<string>();

  if (!hive) {
    return (
      <main className="page empty">
        <h1>还没有蜂巢</h1>
        <p className="muted">
          一起工作的 Bot 会显示在这里。创建蜂巢的功能还没做好，可以先看示例了解界面。
        </p>
        <button type="button" className="button button-primary" onClick={onOpenSample}>
          看示例蜂巢
        </button>
      </main>
    );
  }

  const selected = hive.bees.find((bee) => bee.id === selectedId) ?? hive.bees[0];
  const running = hive.bees.filter((bee) => bee.status === 'running').length;
  const runtime = RUNTIMES.find((candidate) => candidate.id === selected?.runtimeId);

  return (
    <>
      <main className="hive">
        <header className="hive-header">
          <h1>{hive.name}</h1>
          <span className="tag">{running} 个 Bot 执行中</span>
          <span className="tag tag-quiet">示例数据</span>
          <button type="button" className="button push" onClick={onClose}>
            关闭示例
          </button>
        </header>
        <HiveCanvas
          bees={hive.bees}
          waggle={hive.waggle}
          selectedId={selected?.id}
          onSelect={setSelectedId}
        />
        {selected && (
          <footer className="hive-footer">
            <strong>{selected.name}</strong>
            <span className="muted">{selected.activity}</span>
            <span className="muted push">{runtime?.name}</span>
          </footer>
        )}
      </main>
      <HiveActivity hive={hive} />
    </>
  );
}
