import { RUNTIMES } from '@shared/agents';
import type { BeeProfile } from '@shared/hive';
import type { Provider } from '@shared/providers';
import { SOUL_MAX } from '@shared/soul';
import type { ReactNode } from 'react';
import { BEE_ICONS, BeeGlyph } from '../../components/BeeGlyph';
import { Field } from '../../components/Field';
import { ModelSelect } from '../../components/ModelSelect';

interface BotFieldsProps {
  profile: BeeProfile;
  providers: Provider[];
  onChange(patch: Partial<BeeProfile>): void;
  /** 描述框的高度。 */
  rows: number;
  /** 放在描述下面。 */
  children?: ReactNode;
}

/** 新建 Bot 和 Bot 详情共用的表单。 */
export function BotFields({ profile, providers, onChange, rows, children }: BotFieldsProps) {
  return (
    <>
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
                onChange={() => onChange({ icon: icon.value })}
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
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </Field>
      <Field label="描述" hint="就是这个 Bot 的 SOUL.md，每次执行都会带上。支持 Markdown。">
        <textarea
          required
          rows={rows}
          maxLength={SOUL_MAX}
          placeholder="它是谁，负责什么，做事有哪些要求"
          value={profile.instructions}
          onChange={(event) => onChange({ instructions: event.target.value })}
        />
      </Field>
      {children}
      <div className="field-row">
        <Field label="模型" hint="更多模型在“设置 → 模型”里添加。">
          <ModelSelect
            value={profile.model}
            defaultLabel="代理的默认模型"
            providers={providers}
            onChange={(model) => onChange({ model })}
          />
        </Field>
        <Field label="代理">
          <select
            value={profile.runtimeId}
            onChange={(event) => onChange({ runtimeId: event.target.value })}
          >
            {RUNTIMES.map((runtime) => (
              <option key={runtime.id} value={runtime.id}>
                {runtime.name}
                {!runtime.ready && '（还没接入）'}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </>
  );
}
