import type { Bot, Hive } from '@shared/hive';
import { nameOf } from '../../format';
import { PROJECT_VIEWS, SETTINGS_VIEWS, type ViewId } from '../../routes';

/** 空格分开的每个词都要出现，不分大小写。 */
export function matches(query: string, ...fields: string[]): boolean {
  const text = fields.join('\n').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface SearchResult {
  key: string;
  group: string;
  title: string;
  detail: string;
  view: ViewId;
  itemId?: string;
}

const PER_GROUP = 5;

/** 没输入内容时只列页面。 */
export function search(hive: Hive | undefined, bots: Bot[], query: string): SearchResult[] {
  const pages: SearchResult[] = [...PROJECT_VIEWS, ...SETTINGS_VIEWS].map((view) => ({
    key: view.id,
    group: '页面',
    title: view.en,
    detail: view.zh,
    view: view.id,
  }));
  if (!query.trim()) return pages;

  const item = (view: ViewId, group: string, id: string, title: string, detail: string) => ({
    key: `${view}:${id}`,
    group,
    title,
    detail,
    view,
    itemId: id,
  });
  const groups: SearchResult[][] = [
    pages,
    bots.map((bot) => item('bot', 'Bot', bot.id, bot.name, bot.role)),
    hive?.memories.map((memory) => item('comb', '记忆', memory.id, memory.title, memory.body)) ??
      [],
    hive?.decisions.map((decision) =>
      item('quorum', '决策', decision.id, decision.title, decision.detail),
    ) ?? [],
    hive?.waggle.map((message) =>
      item(
        'waggle',
        '通信',
        message.id,
        `${nameOf(hive, message.from)} → ${nameOf(hive, message.to)}`,
        message.text,
      ),
    ) ?? [],
  ];
  return groups.flatMap((group) =>
    group.filter((result) => matches(query, result.title, result.detail)).slice(0, PER_GROUP),
  );
}
