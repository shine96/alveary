/** 下一帧显示到第几个字。落后越多走得越快，所以不会越拖越久。 */
export function nextLength(text: string, shown: number): number {
  const next = shown + Math.max(1, Math.ceil((text.length - shown) / 12));
  // 表情符号占两个位置，不能只显示一半。
  const half = /[\uDC00-\uDFFF]/.test(text.charAt(next));
  return Math.min(text.length, half ? next + 1 : next);
}
