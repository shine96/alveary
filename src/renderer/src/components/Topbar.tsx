import { Mark } from '../brand/Mark';

export function Topbar({ hiveName }: { hiveName: string | undefined }) {
  return (
    <header className="topbar">
      <Mark size={28} />
      <span className="wordmark">Alveary</span>
      {hiveName && <span className="muted">{hiveName}</span>}
    </header>
  );
}
