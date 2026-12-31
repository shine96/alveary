import { canRun, RUNTIMES } from '@shared/agents';
import type { BeeProfile } from '@shared/hive';
import { type Provider, parseModelRef } from '@shared/providers';
import { EFFORT_LABEL, EFFORTS, type Effort } from '@shared/session';
import { SOUL_MAX } from '@shared/soul';
import { BEE_ICONS, BeeGlyph } from '../../components/BeeGlyph';
import { Field } from '../../components/Field';
import { ModelSelect } from '../../components/ModelSelect';

interface BotFieldsProps {
  profile: BeeProfile;
  providers: Provider[];
  onChange(patch: Partial<BeeProfile>): void;
}

interface BotBasicsProps {
  profile: Pick<BeeProfile, 'icon' | 'name' | 'instructions'>;
  onChange(patch: Partial<BeeProfile>): void;
  /** 简介框的高度。 */
  rows: number;
  /** 写在简介下面。 */
  hint?: string;
}

/** 头像、名字和简介。新建时只填这三项。 */
export function BotBasics({
  profile,
  onChange,
  rows,
  hint = '就是这个 Bot 的 SOUL.md，每次执行都会带上。支持 Markdown。',
}: BotBasicsProps) {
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
      <Field label="简介" hint={hint}>
        <textarea
          required
          rows={rows}
          maxLength={SOUL_MAX}
          placeholder="它是谁，负责什么，做事有哪些要求"
          value={profile.instructions}
          onChange={(event) => onChange({ instructions: event.target.value })}
        />
      </Field>
    </>
  );
}

/** Bot 详情里的完整表单。 */
export function BotFields({ profile, providers, onChange }: BotFieldsProps) {
  const runtime = RUNTIMES.find((candidate) => candidate.id === profile.runtimeId);
  const acp = runtime?.transport === 'acp';

  /** 换代理时，新代理用不了的模型改回默认。 */
  function changeRuntime(runtimeId: string) {
    const next = RUNTIMES.find((candidate) => candidate.id === runtimeId);
    const usable =
      next?.transport !== 'acp' || (!next.ownModelsOnly && !!parseModelRef(profile.model));
    onChange({ runtimeId, ...(usable ? {} : { model: '' }) });
  }

  return (
    <>
      <BotBasics profile={profile} onChange={onChange} rows={9} />
      <Field
        label="模型"
        hint={
          runtime?.ownModelsOnly
            ? `${runtime.name} 使用自己账号的默认模型。`
            : runtime?.needsModel
              ? `${runtime.name} 必须选一个模型，在“设置 → 模型”里添加。`
              : '更多模型在“设置 → 模型”里添加。'
        }
      >
        <ModelSelect
          value={profile.model}
          defaultLabel={runtime?.needsModel ? '还没选择' : '代理的默认模型'}
          providers={runtime?.ownModelsOnly ? [] : providers}
          claude={!acp}
          onChange={(model) => onChange({ model })}
        />
      </Field>
      <Field
        label="思考程度"
        hint={
          runtime?.ownModelsOnly
            ? `${runtime.name} 使用自己的设置。`
            : '越高想得越久，用量也越多。模型不支持时不起作用。'
        }
      >
        <select
          disabled={runtime?.ownModelsOnly}
          value={profile.effort ?? ''}
          onChange={(event) =>
            onChange({ effort: (event.target.value || undefined) as Effort | undefined })
          }
        >
          <option value="">默认</option>
          {EFFORTS.map((effort) => (
            <option key={effort} value={effort}>
              {EFFORT_LABEL[effort]}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="代理"
        hint={
          runtime?.preview
            ? '试用：还没有用真实的模型账号测过，安装方法在“设置 → 代理”。'
            : undefined
        }
      >
        <select value={profile.runtimeId} onChange={(event) => changeRuntime(event.target.value)}>
          {RUNTIMES.map((runtime) => (
            <option key={runtime.id} value={runtime.id}>
              {runtime.name}
              {!canRun(runtime) && '（还没接入）'}
              {runtime.preview && '（试用）'}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}
