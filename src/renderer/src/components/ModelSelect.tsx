import {
  CLAUDE_MODELS,
  describeModel,
  modelRef,
  type Provider,
  parseModelRef,
} from '@shared/providers';

interface ModelSelectProps {
  value: string;
  /** 没有单独选择时显示什么。 */
  defaultLabel: string;
  providers: Provider[];
  /** 可以选 Claude Code 登录账号的模型。 */
  claude?: boolean;
  onChange(value: string): void;
  className?: string;
  label?: string;
}

/** 选择模型。供应商和它的模型在“设置 → 模型”里管理。 */
export function ModelSelect({
  value,
  defaultLabel,
  providers,
  claude = true,
  onChange,
  className,
  label,
}: ModelSelectProps) {
  // 旧版本存的 magpie 模型没有供应商前缀，补上才能对应到选项。
  const parsed = parseModelRef(value);
  const current = parsed ? modelRef(parsed.providerId, parsed.model) : value;
  const known =
    (claude && CLAUDE_MODELS.some((model) => model.id === current)) ||
    providers.some(({ id, models }) => models.some((model) => modelRef(id, model) === current));

  return (
    <select
      className={className}
      aria-label={label}
      value={current}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{defaultLabel}</option>
      {claude && (
        <optgroup label="Claude Code 登录账号">
          {CLAUDE_MODELS.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </optgroup>
      )}
      {providers.map((provider) => (
        <optgroup key={provider.id} label={provider.name}>
          {provider.models.map((model) => (
            <option key={model} value={modelRef(provider.id, model)}>
              {model}
            </option>
          ))}
        </optgroup>
      ))}
      {current && !known && <option value={current}>{describeModel(value, providers)}</option>}
    </select>
  );
}
