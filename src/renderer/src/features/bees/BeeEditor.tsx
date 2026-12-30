import { RUNTIMES } from '@shared/agents';
import type { Bee, BeeIcon, BeeProfile, Hive } from '@shared/hive';
import { useState } from 'react';
import { BEE_ICONS } from '../../components/BeeGlyph';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';
import { TEMPLATES } from './templates';

const BLANK: BeeProfile = {
  name: '',
  role: '',
  instructions: '',
  icon: 'compass',
  runtimeId: 'claude-code',
  model: '',
};

interface BeeEditorProps {
  hive: Hive;
  /** 省略时是添加新 Bot。 */
  bee?: Bee;
  dispatch: Dispatch;
  onClose(): void;
}

export function BeeEditor({ hive, bee, dispatch, onClose }: BeeEditorProps) {
  const [profile, setProfile] = useState<BeeProfile>(() => {
    if (!bee) return BLANK;
    const { name, role, instructions, icon, runtimeId, model } = bee;
    return { name, role, instructions, icon, runtimeId, model };
  });
  const change = (patch: Partial<BeeProfile>) => setProfile({ ...profile, ...patch });

  function applyTemplate(template: (typeof TEMPLATES)[number]) {
    // 重名时自动编号，省得用户自己改。
    const taken = new Set(hive.bees.map((existing) => existing.name));
    let name = template.name;
    for (let number = 2; taken.has(name); number += 1) name = `${template.name}-${number}`;
    change({ ...template, name });
  }

  async function save() {
    const base = { hiveId: hive.id, profile };
    const saved = await dispatch(
      bee ? { type: 'bee.update', ...base, beeId: bee.id } : { type: 'bee.add', ...base },
    );
    return saved !== null;
  }

  return (
    <Modal
      title={bee ? `编辑 ${bee.name}` : '添加 Bot'}
      submitLabel={bee ? '保存' : '添加 Bot'}
      onSubmit={save}
      onClose={onClose}
    >
      {!bee && (
        <div className="field">
          <span className="field-label">从内建角色开始</span>
          <div className="actions">
            {TEMPLATES.map((template) => (
              <button
                key={template.name}
                type="button"
                className="button"
                onClick={() => applyTemplate(template)}
              >
                {template.role}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="field-row">
        <Field label="名称">
          <input
            required
            maxLength={40}
            value={profile.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </Field>
        <Field label="角色">
          <input
            required
            maxLength={40}
            placeholder="例如 合规审查"
            value={profile.role}
            onChange={(event) => change({ role: event.target.value })}
          />
        </Field>
      </div>
      <Field label="职责说明（可不填）">
        <textarea
          rows={4}
          maxLength={4000}
          value={profile.instructions}
          onChange={(event) => change({ instructions: event.target.value })}
        />
      </Field>
      <div className="field-row">
        <Field label="代理">
          <select
            value={profile.runtimeId}
            onChange={(event) => change({ runtimeId: event.target.value })}
          >
            {RUNTIMES.map((runtime) => (
              <option key={runtime.id} value={runtime.id}>
                {runtime.name}
                {!runtime.ready && '（还没接入）'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="图标">
          <select
            value={profile.icon}
            onChange={(event) => change({ icon: event.target.value as BeeIcon })}
          >
            {BEE_ICONS.map((icon) => (
              <option key={icon.value} value={icon.value}>
                {icon.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field
        label="模型（可不填）"
        hint="不填就用代理的默认模型。填 magpie 的模型 ID（带斜杠）会经由 magpie 请求。"
      >
        <input
          className="mono"
          maxLength={200}
          value={profile.model}
          onChange={(event) => change({ model: event.target.value })}
        />
      </Field>
    </Modal>
  );
}
