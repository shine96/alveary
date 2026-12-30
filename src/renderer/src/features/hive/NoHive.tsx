interface NoHiveProps {
  onCreate(): void;
  onOpenSample(): void;
}

export function NoHive({ onCreate, onOpenSample }: NoHiveProps) {
  return (
    <main className="page empty">
      <h1>还没有蜂巢</h1>
      <p className="muted">一个蜂巢对应一个项目，里面的 Bot 分工完成同一项工作。</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onCreate}>
          新建蜂巢
        </button>
        <button type="button" className="button" onClick={onOpenSample}>
          添加示例蜂巢
        </button>
      </div>
    </main>
  );
}
