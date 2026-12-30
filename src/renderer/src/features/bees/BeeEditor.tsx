import { RUNTIMES } from '@shared/agents';
import type { Bee, BeeProfile, Hive } from '@shared/hive';
import type { Provider } from '@shared/providers';
import { SOUL_MAX } from '@shared/soul';
import { useState } from 'react';
import { BEE_ICONS, BeeGlyph } from '../../components/BeeGlyph';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { ModelSelect } from '../../components/ModelSelect';
import type { Dispatch } from '../../useHives';
import { TEMPLATES } from './templates';

const BLANK: BeeProfile = {
  name: '',
  instructions: '',
  icon: 'compass',
  runtimeId: 'claude-code',
  model: '',
};

interface BeeEditorProps {
  hive: Hive;
  /** 省略时是添加新 Bot。 */
  bee?: Bee;
  providers: Provider[];
  dispatch: Dispatch;
  onClose(): void;
}

export function BeeEditor({ hive, bee, providers, dispatch, onClose }: BeeEditorProps) {
  const [profile, setProfile] = useState<BeeProfile>(() => {
    if (!bee) return BLANK;
    const { name, instructions, icon, runtimeId, model } = bee;
    return { name, instructions, icon, runtimeId, model };
  });
  const change = (patch: Partial<BeeProfile>) => setProfile({ ...profile, ...patch });

  function applyTemplate(template: (typeof TEMPLATES)[number]) {
    // 重名时自动编号，省得用户自己改。
    const taken = new Set(hive.bees.map((existing) => existing.name));
    let name = template.name;
    for (let number = 2; taken.has(name); number += 1) name = `${template.name}-${number}`;
    change({ name, icon: template.icon, instructions: template.instructions });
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
      title={bee ? `编辑 ${bee.name}` : '新建 Bot'}
      submitLabel={bee ? '保存' : '新建 Bot'}
      onSubmit={save}
      onClose={onClose}
    >
      <fieldset className="field avatar-field">
        <legend className="field-label">头像</legend>
        <div className="avatars">
          {BEE_ICONS.map((icon) => (
            <label key={icon.value} className="avatar" title={icon.label}>
              <input
                type="radio"
                name="avatar"
                aria-label={icon.label}
                checked={profile.icon === icon.value}
                onChange={() => change({ icon: icon.value })}
              />
              <BeeGlyph icon={icon.value} />
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="名字">
        <input
          required
          maxLength={40}
          value={profile.name}
          onChange={(event) => change({ name: event.target.value })}
        />
      </Field>
      <Field label="角色定义" hint="保存到这个 Bot 的 SOUL.md，每次执行都会带上。支持 Markdown。">
        <textarea
          required
          rows={8}
          maxLength={SOUL_MAX}
          placeholder="它是谁，负责什么，做事有哪些要求"
          value={profile.instructions}
          onChange={(event) => change({ instructions: event.target.value })}
        />
      </Field>
      {!bee && (
        <div className="template-row">
          <span className="muted small">用内建角色填写</span>
          {TEMPLATES.map((template) => (
            <button
              key={template.name}
              type="button"
              className="button"
              onClick={() => applyTemplate(template)}
            >
              {template.label}
            </button>
          ))}
        </div>
      )}
      <details className="more-options">
        <summary>代理和模型</summary>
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
        <Field label="模型" hint="更多模型在“设置 → 模型”里添加。">
          <ModelSelect
            value={profile.model}
            defaultLabel="代理的默认模型"
            providers={providers}
            onChange={(model) => change({ model })}
          />
        </Field>
      </details>
    </Modal>
  );
}
