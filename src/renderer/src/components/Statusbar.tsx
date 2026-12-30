import type { MagpieStatus } from '@shared/magpie';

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
  onOpenModels(): void;
}

export function Statusbar({ magpie, onOpenModels }: StatusbarProps) {
  return (
    <footer className="statusbar">
      <span>所有 Bot 都在这台电脑上工作</span>
      <button type="button" onClick={onOpenModels}>
        {describe(magpie)}
      </button>
    </footer>
  );
}
