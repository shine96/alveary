import type { DetectedRuntime, RuntimeTransport } from '@shared/agents';
import { useCallback, useEffect, useState } from 'react';

const TRANSPORT_LABEL: Record<RuntimeTransport, string> = {
  'claude-agent-sdk': 'Claude Agent SDK',
  'codex-app-server': 'codex app-server',
  'pi-rpc': 'pi --mode rpc',
  acp: 'ACP',
};

export function AgentsView() {
  const [runtimes, setRuntimes] = useState<DetectedRuntime[] | null>(null);

  const detect = useCallback(async () => {
    setRuntimes(null);
    setRuntimes(await window.alveary.detectAgents());
  }, []);
  useEffect(() => void detect(), [detect]);

  return (
    <main className="page">
      <header className="page-header">
        <h1>
          Agents <small>代理</small>
        </h1>
        <button type="button" className="button" disabled={!runtimes} onClick={() => void detect()}>
          重新检测
        </button>
      </header>
      {runtimes ? (
        <table className="table">
          <thead>
            <tr>
              <th scope="col">代理</th>
              <th scope="col">接入方式</th>
              <th scope="col">Alveary 支持</th>
              <th scope="col">这台电脑</th>
            </tr>
          </thead>
          <tbody>
            {runtimes.map((runtime) => (
              <tr key={runtime.id}>
                <th scope="row">
                  <span className="runtime">
                    <span className="glyph" aria-hidden="true">
                      {runtime.glyph}
                    </span>
                    {runtime.name}
                  </span>
                </th>
                <td className="mono">{TRANSPORT_LABEL[runtime.transport]}</td>
                <td>{runtime.ready ? '可以使用' : <span className="muted">还没接入</span>}</td>
                <td>
                  {runtime.transport === 'claude-agent-sdk' ? (
                    '应用自带，不需要安装'
                  ) : runtime.installed ? (
                    <>
                      已安装 {runtime.version}
                      <span className="mono muted block">{runtime.path}</span>
                    </>
                  ) : (
                    <span className="muted">
                      没找到 <span className="mono">{runtime.command}</span> 命令
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">正在检测…</p>
      )}
    </main>
  );
}
