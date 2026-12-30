import type { Bee, Hive } from '@shared/hive';

const LABEL: Record<Bee['status'], string> = {
  running: '执行中',
  waiting: '等你确认',
  idle: '空闲',
  failed: '出错',
};

export function statusLabel(hive: Hive, bee: Bee): string {
  return hive.paused && bee.status === 'running' ? '已暂停' : LABEL[bee.status];
}
