import { HIVE_VIEWS, SETTINGS_VIEWS, type ViewId } from '../routes';

/** 设计已定稿、功能还没写的页面。实现后从 App 的 default 分支里移走。 */
export function ComingSoon({ view }: { view: ViewId }) {
  const item = [...HIVE_VIEWS, ...SETTINGS_VIEWS].find((candidate) => candidate.id === view);
  return (
    <main className="page">
      <h1>
        {item?.en} <small>{item?.zh}</small>
      </h1>
      <p className="muted">这一页还没做好。</p>
    </main>
  );
}
