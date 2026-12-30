interface NoHiveProps {
  onCreate(): void;
  onOpenSample(): void;
}

export function NoHive({ onCreate, onOpenSample }: NoHiveProps) {
  return (
    <main className="page empty">
      <h1>还没有项目</h1>
      <p className="muted">一个项目对应一个文件夹，里面可以有多个 Bot 一起干活。</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onCreate}>
          新建项目
        </button>
        <button type="button" className="button" onClick={onOpenSample}>
          添加示例项目
        </button>
      </div>
    </main>
  );
}
