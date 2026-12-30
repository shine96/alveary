interface FiltersProps<Value extends string> {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange(value: Value): void;
}

/** 一排互斥的筛选按钮，也用来选规则档位。 */
export function Filters<Value extends string>({
  label,
  options,
  value,
  onChange,
}: FiltersProps<Value>) {
  return (
    <fieldset className="filters" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="filter"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}
