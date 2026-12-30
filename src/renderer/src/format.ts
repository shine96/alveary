import type { Hive } from '@shared/hive';

const time = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const day = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });

/** 当天只显示时间，更早的带上日期。 */
export function formatTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const clock = time.format(date);
  return date.toDateString() === now.toDateString() ? clock : `${day.format(date)} ${clock}`;
}

const PLACES: Record<string, string> = {
  user: '你',
  hive: '整个项目',
  quorum: 'Quorum',
  comb: 'Comb',
};

/** 把消息、记忆和投票里的 id 换成名字。 */
export function nameOf(hive: Hive, id: string): string {
  return PLACES[id] ?? hive.bees.find((bee) => bee.id === id)?.name ?? '已移除的 Bot';
}
