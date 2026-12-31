import { matches } from '../search/match';

export interface Slash {
  /** `/` 的位置。 */
  start: number;
  /** `/` 后面到光标的文字。 */
  query: string;
}

/** 光标正停在一个 `/词` 后面时返回它。路径、网址和日期里的 `/` 不算。 */
export function slashAt(text: string, caret: number): Slash | null {
  if (/^\S/.test(text.slice(caret))) return null;
  const match = /(^|[^\w/:.~\\-])\/([^\s/]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[2] ?? '';
  return { start: caret - query.length - 1, query };
}

/** 单独输入时可以按说明搜索。写在句子里时只认名字，免得普通文字也弹出菜单。 */
export function filterSlash<Option extends { name: string; about: string; keywords?: string }>(
  options: Option[],
  text: string,
  { start, query }: Slash,
): Option[] {
  const alone = !text.slice(0, start).trim();
  return options.filter(({ name, about, keywords = '' }) =>
    matches(query, name, keywords, alone ? about : ''),
  );
}
