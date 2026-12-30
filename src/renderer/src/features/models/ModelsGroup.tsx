import type { MagpieModel, MagpieStatus } from '@shared/magpie';
import { SettingsGroup } from '../../components/SettingsGroup';

function summary(status: MagpieStatus | null): { label: string; detail: string } {
  switch (status?.state) {
    case undefined:
      return { label: '正在检测', detail: '稍等片刻。' };
    case 'online':
      return { label: '已连接', detail: status.url };
    case 'offline':
      return { label: '没有运行', detail: `启动 magpie 后会自动连上 ${status.url}。` };
    case 'error':
      return { label: '连接异常', detail: `${status.url} 返回了错误：${status.message}` };
  }
}

/** 模型可能有几百个，默认收起。 */
function ModelRow({ title, models }: { title: string; models: MagpieModel[] }) {
  if (models.length === 0) return null;
  return (
    <details className="rule-details">
      <summary className="rule">
        <strong>{title}</strong>
        <span className="muted">{models.length} 个</span>
      </summary>
      <ul className="plain-list model-list">
        {models.map((model) => (
          <li key={model.id} className="mono">
            {model.id}
          </li>
        ))}
      </ul>
    </details>
  );
}

interface ModelsGroupProps {
  status: MagpieStatus | null;
  onRefresh(): Promise<void>;
}

export function ModelsGroup({ status, onRefresh }: ModelsGroupProps) {
  const { label, detail } = summary(status);
  return (
    <SettingsGroup id="models" title="模型">
      <div className="rule">
        <span className="shrink">
          <strong>magpie</strong>
          <span className="muted small block">{detail}</span>
        </span>
        <span className="actions">
          <span className={status?.state === 'online' ? 'tag tag-ok' : 'tag tag-quiet'}>
            {label}
          </span>
          <button type="button" className="button" onClick={() => void onRefresh()}>
            重新检测
          </button>
        </span>
      </div>
      {status?.state === 'online' && (
        <>
          <ModelRow title="路由组" models={status.groups} />
          <ModelRow title="模型" models={status.models} />
        </>
      )}
    </SettingsGroup>
  );
}
