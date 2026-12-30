import type { MagpieStatus } from '@shared/magpie';
import type { UpdateState } from '@shared/update';

function describe(status: MagpieStatus | null): string {
  switch (status?.state) {
    case undefined:
      return '正在检测 magpie';
    case 'online':
      return `magpie 已连接 ${new URL(status.url).host}`;
    case 'offline':
      return 'magpie 没有运行';
    case 'error':
      return 'magpie 连接异常';
  }
}

interface StatusbarProps {
  magpie: MagpieStatus | null;
  update: UpdateState;
  onOpenModels(): void;
  onOpenUpdates(): void;
}

export function Statusbar({ magpie, update, onOpenModels, onOpenUpdates }: StatusbarProps) {
  return (
    <footer className="statusbar">
      <button type="button" onClick={onOpenUpdates}>
        Alveary {__RELEASE_VERSION__}
        {update.status === 'ready' && `，${update.version} 可以更新`}
      </button>
      <button type="button" onClick={onOpenModels}>
        {describe(magpie)}
      </button>
    </footer>
  );
}
