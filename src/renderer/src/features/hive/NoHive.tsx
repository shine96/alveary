interface NoHiveProps {
  onCreate(): void;
  onCreateBot(): void;
}

export function NoHive({ onCreate, onCreateBot }: NoHiveProps) {
  return (
    <main className="page empty">
      <h1>还没有项目</h1>
      <p className="muted">
        一个项目对应一个文件夹，里面可以有多个 Bot 一起干活。也可以先新建一个 Bot，直接和它聊。
      </p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onCreate}>
          新建项目
        </button>
        <button type="button" className="button" onClick={onCreateBot}>
          新建 Bot
        </button>
      </div>
    </main>
  );
}
