import { Mark } from '../brand/Mark';

interface TopbarProps {
  hiveName: string | undefined;
  onSearch(): void;
}

export function Topbar({ hiveName, onSearch }: TopbarProps) {
  return (
    <header className="topbar">
      <Mark size={28} />
      <span className="wordmark">Alveary</span>
      {hiveName && <span className="muted topbar-hive">{hiveName}</span>}
      <button type="button" className="search-button" onClick={onSearch}>
        <span>搜索 Bot、记忆、通信和决策</span>
        <kbd>{window.alveary.platform === 'darwin' ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
    </header>
  );
}
