import { RUNTIMES } from '@shared/agents';
import type { Hive } from '@shared/hive';
import { useState } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import { Modal } from '../../components/Modal';
import { formatTime, nameOf } from '../../format';
import type { Navigate } from '../../routes';
import type { Dispatch } from '../../useHives';
import { statusLabel } from '../hive/status';
import { BeeEditor } from './BeeEditor';

interface BeesViewProps {
  hive: Hive;
  dispatch: Dispatch;
  navigate: Navigate;
  initialId: string | undefined;
}

export function BeesView({ hive, dispatch, navigate, initialId }: BeesViewProps) {
  const [selectedId, setSelectedId] = useState(initialId);
  const [dialog, setDialog] = useState<'add' | 'edit' | 'remove' | null>(null);
  const closeDialog = () => setDialog(null);

  const bee = hive.bees.find((candidate) => candidate.id === selectedId) ?? hive.bees[0];
  const messages = hive.waggle
    .filter((message) => message.from === bee?.id || message.to === bee?.id)
    .reverse();

  return (
    <>
      <section className="list-pane" aria-label="蜂巢里的 Bot">
        <h1>
          Bees <small>Bot</small>
        </h1>
        {hive.bees.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            className="row"
            aria-pressed={candidate === bee}
            onClick={() => setSelectedId(candidate.id)}
          >
            <BeeGlyph icon={candidate.icon} />
            <span className="row-main">
              <strong className="ellipsis">{candidate.name}</strong>
              <span className="muted small ellipsis">
                {candidate.role}，{statusLabel(hive, candidate)}
              </span>
            </span>
          </button>
        ))}
        <button type="button" className="button list-add" onClick={() => setDialog('add')}>
          添加 Bot
        </button>
      </section>
      {bee ? (
        <main className="page">
          <header className="page-header">
            <div>
              <h2 className="detail-title">{bee.name}</h2>
              <p className="muted">
                {bee.role}，{statusLabel(hive, bee)}
              </p>
            </div>
            <span className="actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => navigate('sessions', bee.id)}
              >
                打开会话
              </button>
              <button type="button" className="button" onClick={() => setDialog('edit')}>
                编辑
              </button>
              <button type="button" className="button" onClick={() => setDialog('remove')}>
                移除
              </button>
            </span>
          </header>
          <dl className="facts">
            <dt>此刻</dt>
            <dd>{bee.activity}</dd>
            <dt>代理</dt>
            <dd>{RUNTIMES.find((runtime) => runtime.id === bee.runtimeId)?.name}</dd>
            <dt>模型</dt>
            <dd>{bee.model ? <span className="mono">{bee.model}</span> : '代理的默认模型'}</dd>
            <dt>职责</dt>
            <dd className="prose">{bee.instructions || '没有填写'}</dd>
          </dl>
          {bee.waitingFor && bee.status === 'waiting' && (
            <section className="banner banner-ask">
              <span>{bee.activity}</span>
              <button
                type="button"
                className="button button-confirm push"
                onClick={() => navigate('quorum', bee.waitingFor)}
              >
                去处理
              </button>
            </section>
          )}
          <section>
            <h3>通信</h3>
            {messages.length === 0 && <p className="muted">还没有消息。</p>}
            <ul className="plain-list ruled">
              {messages.map((message) => (
                <li key={message.id}>
                  <span>
                    <strong>
                      {nameOf(hive, message.from)} → {nameOf(hive, message.to)}
                    </strong>
                    <span className="block">{message.text}</span>
                  </span>
                  <time className="muted small" dateTime={message.at}>
                    {formatTime(message.at)}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        </main>
      ) : (
        <main className="page empty">
          <h2 className="detail-title">还没有 Bot</h2>
          <p className="muted">每个 Bot 负责一种角色，例如调研、撰写或审查。</p>
          <button type="button" className="button button-primary" onClick={() => setDialog('add')}>
            添加 Bot
          </button>
        </main>
      )}
      {dialog === 'add' && <BeeEditor hive={hive} dispatch={dispatch} onClose={closeDialog} />}
      {dialog === 'edit' && bee && (
        <BeeEditor hive={hive} bee={bee} dispatch={dispatch} onClose={closeDialog} />
      )}
      {dialog === 'remove' && bee && (
        <Modal
          title={`移除 ${bee.name}？`}
          submitLabel="移除 Bot"
          danger
          onSubmit={async () =>
            (await dispatch({ type: 'bee.remove', hiveId: hive.id, beeId: bee.id })) !== null
          }
          onClose={closeDialog}
        >
          <p>它发过的消息和投过的票会保留，只给它用的记忆会停用。</p>
        </Modal>
      )}
    </>
  );
}
