import type { Hive } from '@shared/hive';
import { useState } from 'react';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';

interface HiveSettingsProps {
  hive: Hive;
  dispatch: Dispatch;
  onClose(): void;
}

export function HiveSettings({ hive, dispatch, onClose }: HiveSettingsProps) {
  const [name, setName] = useState(hive.name);
  const [goal, setGoal] = useState(hive.goal);
  const [removing, setRemoving] = useState(false);
  const target = { hiveId: hive.id };

  if (removing) {
    return (
      <Modal
        key="remove"
        title={`删除“${hive.name}”？`}
        submitLabel="删除项目"
        danger
        onSubmit={async () => (await dispatch({ type: 'hive.remove', ...target })) !== null}
        onClose={() => setRemoving(false)}
      >
        <p>
          会删除它的 {hive.bees.length} 个 Bot、{hive.waggle.length} 条通信、
          {hive.memories.length} 条记忆和 {hive.decisions.length} 项决策，不能恢复。
        </p>
        <p className="muted">项目文件夹里的文件不受影响，审计记录也会保留。</p>
      </Modal>
    );
  }

  return (
    <Modal
      key="edit"
      title="项目设置"
      submitLabel="保存"
      onSubmit={async () =>
        (await dispatch({ type: 'hive.update', ...target, name, goal })) !== null
      }
      onClose={onClose}
    >
      <Field label="名称">
        <input
          required
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="目标（可不填）" hint="所有 Bot 都会看到。">
        <textarea
          rows={3}
          maxLength={1000}
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
        />
      </Field>
      <button type="button" className="link error" onClick={() => setRemoving(true)}>
        删除这个项目
      </button>
    </Modal>
  );
}
