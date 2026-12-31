import {
  type AgentInstall,
  canRun,
  type DetectedRuntime,
  type RuntimeTransport,
} from '@shared/agents';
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
  const from = runtime.app ? `${runtime.app} 桌面版自带` : (runtime.path ?? '');
  return `已安装 ${runtime.version ?? ''}，${from}`;
}

export function AgentsGroup() {
  const [runtimes, setRuntimes] = useState<DetectedRuntime[] | null>(null);

  const [installs, setInstalls] = useState<AgentInstall[]>([]);

  const detect = useCallback(async () => {
    setRuntimes(null);
    setRuntimes(await window.alveary.detectAgents());
  }, []);
  useEffect(() => void detect(), [detect]);
  useEffect(() => {
    void window.alveary.listInstalls().then(setInstalls);
    return window.alveary.onInstallsChanged(setInstalls);
  }, []);

  // 装完后只更新列表，不闪回“正在检测”。
  const install = async (id: string) => {
    await window.alveary.installAgent(id);
    setRuntimes(await window.alveary.detectAgents());
  };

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
        <RuntimeRow
          key={runtime.id}
          runtime={runtime}
          installing={installs.find(({ id }) => id === runtime.id)}
          onInstall={() => void install(runtime.id)}
        />
      ))}
    </SettingsGroup>
  );
}

interface RowProps {
  runtime: DetectedRuntime;
  installing: AgentInstall | undefined;
  onInstall: () => void;
}

function RuntimeRow({ runtime, installing, onInstall }: RowProps) {
  const command =
    (window.alveary.platform === 'win32' && runtime.installWindows) || runtime.install;
  const canInstall = canRun(runtime) && !runtime.installed && !!command;
  const running = !!installing?.running;
  // Claude Code 随应用附带，不用检测。
  const connected = canRun(runtime) && (runtime.installed || !command);
  return (
    <div className="rule">
      <span className="runtime shrink">
        <span className="glyph" aria-hidden="true">
          {runtime.glyph}
        </span>
        <span className="shrink">
          <strong>{runtime.name}</strong>
          <span className="muted small block ellipsis" title={runtime.path}>
            {onThisComputer(runtime)}，通过 {TRANSPORT_LABEL[runtime.transport]} 接入
          </span>
          {canInstall && !running && <code className="small block">{command}</code>}
          {canInstall && installing && (
            <span
              className={`small block ${running ? 'muted ellipsis' : 'error'}`}
              role="status"
              title={installing.message}
            >
              {running ? `正在安装：${installing.message}` : installing.message}
            </span>
          )}
        </span>
      </span>
      <span className="rule-actions">
        {connected && <span className="tag tag-ok">已接入</span>}
        {!canRun(runtime) && <span className="tag tag-quiet">还没接入</span>}
        {canInstall &&
          (running ? (
            <button
              type="button"
              className="button"
              onClick={() => void window.alveary.cancelInstall(runtime.id)}
            >
              停止
            </button>
          ) : (
            <button
              type="button"
              className="button"
              aria-label={`安装 ${runtime.name}`}
              onClick={onInstall}
            >
              {installing ? '重试' : '安装'}
            </button>
          ))}
      </span>
    </div>
  );
}
