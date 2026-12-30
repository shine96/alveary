import type { Hive, Memory, MemoryContent } from '@shared/hive';
import { useState } from 'react';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';
import { KINDS } from './labels';

interface MemoryEditorProps {
  hive: Hive;
  /** 省略时是添加新记忆。 */
  memory?: Memory;
  dispatch: Dispatch;
  onClose(): void;
}

export function MemoryEditor({ hive, memory, dispatch, onClose }: MemoryEditorProps) {
  const [content, setContent] = useState<MemoryContent>(() => ({
    kind: memory?.kind ?? 'fact',
    title: memory?.title ?? '',
    body: memory?.body ?? '',
    source: memory?.source ?? '',
    // 原来的 Bot 已经移除时，退回到整个蜂巢。
    scope: hive.bees.some((bee) => bee.id === memory?.scope) ? (memory?.scope ?? 'hive') : 'hive',
  }));
  const change = (patch: Partial<MemoryContent>) => setContent({ ...content, ...patch });

  async function save() {
    const base = { hiveId: hive.id, content };
    const saved = await dispatch(
      memory
        ? { type: 'memory.update', ...base, memoryId: memory.id }
        : { type: 'memory.add', ...base },
    );
    return saved !== null;
  }

  return (
    <Modal
      title={memory ? '编辑记忆' : '添加记忆'}
      submitLabel={memory ? '保存' : '添加记忆'}
      onSubmit={save}
      onClose={onClose}
    >
      <Field label="一句话">
        <input
          required
          maxLength={120}
          placeholder="例如 对外价格调整必须由人批准"
          value={content.title}
          onChange={(event) => change({ title: event.target.value })}
        />
      </Field>
      <Field label="详细说明（可不填）">
        <textarea
          rows={4}
          maxLength={4000}
          value={content.body}
          onChange={(event) => change({ body: event.target.value })}
        />
      </Field>
      <div className="field-row">
        <Field label="类型">
          <select
            value={content.kind}
            onChange={(event) => change({ kind: event.target.value as Memory['kind'] })}
          >
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="谁能用">
          <select value={content.scope} onChange={(event) => change({ scope: event.target.value })}>
            <option value="hive">整个项目</option>
            {hive.bees.map((bee) => (
              <option key={bee.id} value={bee.id}>
                只给 {bee.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="来源（可不填）">
        <input
          maxLength={200}
          value={content.source}
          onChange={(event) => change({ source: event.target.value })}
        />
      </Field>
    </Modal>
  );
}
