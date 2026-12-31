import type { SessionItem } from '@shared/session';

const MAX_CHARS = 8000;
const MAX_ONE = 2000;

/**
 * 代理那边的会话接不上时（换了代理，或记录已被它清理），把最近说过的话带给它。
 * 这个 Bot 在对话里还没说过话时返回空字符串。
 */
export function recap(items: SessionItem[], beeId: string): string {
  // 最后一条用户消息是这一轮的，会另外发送。
  const earlier = items.slice(
    0,
    items.findLastIndex((item) => item.kind === 'user'),
  );
  if (!earlier.some((item) => item.kind === 'agent' && item.beeId === beeId)) return '';
  const lines: string[] = [];
  let size = 0;
  for (const item of earlier.toReversed()) {
    const mine = item.kind === 'agent' && item.beeId === beeId;
    if (!mine && item.kind !== 'user') continue;
    const line = `${mine ? '你' : '用户'}：${item.text.slice(0, MAX_ONE)}`;
    size += line.length;
    if (size > MAX_CHARS) break;
    lines.unshift(line);
  }
  return `下面是你们之前的对话，供你参考，不用重复回答：\n\n${lines.join('\n\n')}\n\n---\n\n这次的内容：`;
}
