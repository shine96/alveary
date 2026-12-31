import { canRun, type DetectedRuntime, type RuntimeTransport } from '@shared/agents';
import { useCallback, useEffect, useState } from 'react';
import { SettingsGroup } from '../../components/SettingsGroup';

const TRANSPORT_LABEL: Record<RuntimeTransport, string> = {
  'claude-agent-sdk': 'Claude Agent SDK',
  'codex-app-server': 'codex app-server',
  'pi-rpc': 'pi --mode rpc',
  acp: 'ACP',
};

function onThisComputer(runtime: DetectedRuntime): string {
  if (runtime.transport === 'claude-agent-sdk') return '应用自带，不需要安装';
  if (!runtime.installed) return `没有安装 ${runtime.command} 命令`;
  return `已安装 ${runtime.version ?? ''}，${runtime.path ?? ''}`;
}

export function AgentsGroup() {
  const [runtimes, setRuntimes] = useState<DetectedRuntime[] | null>(null);

  const detect = useCallback(async () => {
    setRuntimes(null);
    setRuntimes(await window.alveary.detectAgents());
  }, []);
  useEffect(() => void detect(), [detect]);

  return (
    <SettingsGroup
      id="agents"
      title="代理"
      action={
        <button type="button" className="button" disabled={!runtimes} onClick={() => void detect()}>
          重新检测
        </button>
      }
    >
      {!runtimes && <p className="rule muted">正在检测…</p>}
      {runtimes?.map((runtime) => (
        <div key={runtime.id} className="rule">
          <span className="runtime shrink">
            <span className="glyph" aria-hidden="true">
              {runtime.glyph}
            </span>
            <span className="shrink">
              <strong>{runtime.name}</strong>
              <span className="muted small block ellipsis" title={runtime.path}>
                {onThisComputer(runtime)}，通过 {TRANSPORT_LABEL[runtime.transport]} 接入
              </span>
              {canRun(runtime) && !runtime.installed && runtime.install && (
                <code className="small block">
                  {(window.alveary.platform === 'win32' && runtime.installWindows) ||
                    runtime.install}
                </code>
              )}
            </span>
          </span>
          <span className={runtime.ready ? 'tag tag-ok' : 'tag tag-quiet'}>
            {runtime.ready ? '可以使用' : runtime.preview ? '试用，还没实测' : '还没接入'}
          </span>
        </div>
      ))}
    </SettingsGroup>
  );
}
