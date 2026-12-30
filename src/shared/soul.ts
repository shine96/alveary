/** 角色定义最长多少字。 */
export const SOUL_MAX = 20_000;

/** 从角色定义里取一句短的，显示在 Bot 名字下面。 */
export function summarizeSoul(soul: string): string {
  for (const line of soul.split('\n')) {
    // 去掉 Markdown 的标题、列表和引用符号。
    const text = line
      .replace(/^[\s#>*-]+/, '')
      .replace(/[*_`]+/g, '')
      .trim();
    if (text) return text.length > 40 ? `${text.slice(0, 39)}…` : text;
  }
  return '';
}
