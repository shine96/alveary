import { RUNTIMES } from '@shared/agents';
import type { Hive } from '@shared/hive';
import { type FormEvent, useState } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import type { Navigate } from '../../routes';
import { useSessions } from '../../useSessions';
import { statusLabel } from '../hive/status';
import { SessionLog } from './SessionLog';

interface SessionsViewProps {
  hive: Hive;
  navigate: Navigate;
  initialId: string | undefined;
}

export function SessionsView({ hive, navigate, initialId }: SessionsViewProps) {
  const sessions = useSessions(hive.id);
  const [selectedId, setSelectedId] = useState(initialId);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const bee = hive.bees.find((candidate) => candidate.id === selectedId) ?? hive.bees[0];
  if (!bee) {
    return (
      <main className="page empty">
        <h1>还没有会话</h1>
        <p className="muted">先添加一个 Bot，再把工作交给它。</p>
        <button type="button" className="button button-primary" onClick={() => navigate('bees')}>
          去添加 Bot
        </button>
      </main>
    );
  }
  const beeId = bee.id;
  const session = sessions.find((candidate) => candidate.beeId === beeId);
  const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);

  async function send(event: FormEvent) {
    event.preventDefault();
    const reason = await window.alveary.sendPrompt(hive.id, beeId, text);
    setProblem(reason);
    if (!reason) setText('');
  }

  return (
    <>
      <section className="list-pane" aria-label="选择 Bot">
        <h1>
          Sessions <small>会话</small>
        </h1>
        {hive.bees.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            className="row"
            aria-pressed={candidate === bee}
            onClick={() => {
              setSelectedId(candidate.id);
              setText('');
              setProblem(null);
            }}
          >
            <BeeGlyph icon={candidate.icon} />
            <span className="row-main">
              <strong className="ellipsis">{candidate.name}</strong>
              <span className="muted small ellipsis">{candidate.role}</span>
            </span>
            {candidate.status !== 'idle' && (
              <span className={candidate.status === 'waiting' ? 'tag tag-ask' : 'tag'}>
                {statusLabel(hive, candidate)}
              </span>
            )}
          </button>
        ))}
      </section>
      <main className="content">
        <header className="content-header">
          <div className="page-header">
            <div>
              <h2 className="detail-title">{bee.name}</h2>
              <p className="muted small">
                {runtime?.name}，{bee.model || '默认模型'}
              </p>
            </div>
            {session?.running && (
              <button
                type="button"
                className="button"
                onClick={() => void window.alveary.stopSession(beeId)}
              >
                停下
              </button>
            )}
          </div>
        </header>
        {session && session.items.length > 0 ? (
          <SessionLog key={beeId} items={session.items} />
        ) : (
          <p className="muted session-empty">
            {runtime?.ready
              ? '交代一件事，它会在项目文件夹里执行。对话在关闭应用后不保留。'
              : `${runtime?.name} 还没有接入，目前只有 Claude Code 能执行工作。`}
          </p>
        )}
        {problem && (
          <p className="modal-error error session-problem" role="alert">
            {problem}
          </p>
        )}
        <form className="composer" onSubmit={send}>
          <input
            aria-label={`交代给 ${bee.name} 的事`}
            placeholder={`交代给 ${bee.name} 一件事`}
            value={text}
            disabled={!runtime?.ready}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="submit"
            className="button button-primary"
            disabled={!runtime?.ready || session?.running || !text.trim()}
          >
            发送
          </button>
        </form>
      </main>
    </>
  );
}
