import type { MagpieModel, MagpieStatus } from '@shared/magpie';

function summary(status: MagpieStatus | null): { title: string; detail: string } {
  switch (status?.state) {
    case undefined:
      return { title: '正在检测 magpie', detail: '稍等片刻。' };
    case 'online':
      return {
        title: 'magpie 已连接',
        detail: `${status.url}，${status.groups.length} 个路由组，${status.models.length} 个模型。`,
      };
    case 'offline':
      return {
        title: 'magpie 没有运行',
        detail: `启动 magpie 后会自动连上 ${status.url}。`,
      };
    case 'error':
      return { title: 'magpie 连接异常', detail: `${status.url} 返回了错误：${status.message}` };
  }
}

function ModelList({ title, models }: { title: string; models: MagpieModel[] }) {
  if (models.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul className="plain-list ruled">
        {models.map((model) => (
          <li key={model.id}>
            <span className="mono">{model.id}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ModelsViewProps {
  status: MagpieStatus | null;
  onRefresh(): Promise<void>;
}

export function ModelsView({ status, onRefresh }: ModelsViewProps) {
  const { title, detail } = summary(status);
  return (
    <main className="page">
      <h1>
        Models <small>模型</small>
      </h1>
      <section className="banner">
        <div>
          <strong>{title}</strong>
          <p className="muted">{detail}</p>
        </div>
        <button type="button" className="button push" onClick={() => void onRefresh()}>
          重新检测
        </button>
      </section>
      {status?.state === 'online' && (
        <>
          <ModelList title="路由组" models={status.groups} />
          <ModelList title="模型" models={status.models} />
        </>
      )}
    </main>
  );
}
