interface Tab<Id extends string> {
  id: Id;
  en: string;
  zh: string;
  /** 等用户处理的数量。 */
  asking?: number;
}

interface TabsProps<Id extends string> {
  label: string;
  tabs: readonly Tab<Id>[];
  current: string;
  onSelect(id: Id): void;
}

export function Tabs<Id extends string>({ label, tabs, current, onSelect }: TabsProps<Id>) {
  return (
    <nav className="tabs" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="tab"
          aria-current={tab.id === current ? 'page' : undefined}
          onClick={() => onSelect(tab.id)}
        >
          {tab.en} <span className="muted small">{tab.zh}</span>
          {!!tab.asking && <span className="tag tag-ask">{tab.asking}</span>}
        </button>
      ))}
    </nav>
  );
}
