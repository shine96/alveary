import type { ReactNode } from 'react';

interface SettingsGroupProps {
  /** 其他页面用它定位到这一组。 */
  id: string;
  title: string;
  /** 放在标题右边，对整组起作用。 */
  action?: ReactNode;
  children: ReactNode;
}

/** 设置页里的一组。里面放若干个 `.rule` 行。 */
export function SettingsGroup({ id, title, action, children }: SettingsGroupProps) {
  return (
    <section id={`settings-${id}`} className="settings-group" aria-labelledby={`${id}-title`}>
      <header className="page-header">
        <h2 id={`${id}-title`}>{title}</h2>
        {action}
      </header>
      <div className="rules">{children}</div>
    </section>
  );
}
