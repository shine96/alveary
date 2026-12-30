import type { ReactNode } from 'react';

/** 带标签的表单项。`children` 必须是一个可以被 label 关联的控件。 */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: 控件由 children 传入，嵌套在 label 里。
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}
