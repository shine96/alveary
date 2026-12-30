import type { Decision, Hive } from '@shared/hive';
import { agreedVotes, decisionStatus } from '@shared/quorum';
import { useState } from 'react';
import { formatTime, nameOf } from '../../format';
import type { Navigate } from '../../routes';
import type { Dispatch } from '../../useHives';
import { decisionLabel, decisionTag } from './labels';
import { ProposeDecision } from './ProposeDecision';
import { Ruling } from './Ruling';

const VOTE: Record<Decision['votes'][number]['choice'], { label: string; className: string }> = {
  agree: { label: '同意', className: 'tag tag-ok' },
  disagree: { label: '反对', className: 'tag tag-ask' },
  pending: { label: '还没表态', className: 'tag tag-quiet' },
};

interface QuorumViewProps {
  hive: Hive;
  dispatch: Dispatch;
  navigate: Navigate;
  initialId: string | undefined;
}

export function QuorumView({ hive, dispatch, navigate, initialId }: QuorumViewProps) {
  const [selectedId, setSelectedId] = useState(initialId);
  const [proposing, setProposing] = useState(false);
  const decision =
    hive.decisions.find((candidate) => candidate.id === selectedId) ?? hive.decisions[0];

  return (
    <>
      <section className="list-pane" aria-label="决策列表">
        <h1>
          Quorum <small>决策共识</small>
        </h1>
        {hive.decisions.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            className="row"
            aria-pressed={candidate === decision}
            onClick={() => setSelectedId(candidate.id)}
          >
            <span className="row-main">
              <strong>{candidate.title}</strong>
              <span className="muted small">{formatTime(candidate.at)}</span>
            </span>
            <span className={decisionTag(candidate)}>{decisionLabel(candidate)}</span>
          </button>
        ))}
        <button type="button" className="button list-add" onClick={() => setProposing(true)}>
          发起决策
        </button>
      </section>
      {decision ? (
        <main className="page page-narrow">
          <div>
            <h2 className="decision-title">{decision.title}</h2>
            {decision.detail && <p className="prose">{decision.detail}</p>}
          </div>
          {decision.votes.length > 0 && (
            <div className="tally">
              <progress
                value={agreedVotes(decision)}
                max={decision.votes.length}
                aria-label="同意票数"
              />
              <strong>
                {agreedVotes(decision)} / {decision.votes.length} 同意
              </strong>
            </div>
          )}
          <Ruling
            key={decision.id}
            decision={decision}
            status={decisionStatus(decision)}
            onRule={(choice, note) =>
              dispatch({
                type: 'decision.rule',
                hiveId: hive.id,
                decisionId: decision.id,
                choice,
                note,
              })
            }
            onReopen={() =>
              dispatch({ type: 'decision.reopen', hiveId: hive.id, decisionId: decision.id })
            }
          />
          <section>
            <h3>各方意见</h3>
            {decision.votes.length === 0 && <p className="muted">没有 Bot 参与表态。</p>}
            <ul className="plain-list ruled votes">
              {decision.votes.map((vote) => (
                <li key={vote.beeId}>
                  <strong>{nameOf(hive, vote.beeId)}</strong>
                  <span className="vote-reason">{vote.reason}</span>
                  <span className={VOTE[vote.choice].className}>{VOTE[vote.choice].label}</span>
                </li>
              ))}
            </ul>
          </section>
          <p className="muted small">
            80% 的 Bot 同意就通过。
            {decision.needsUser && !decision.ruling && '这一项还需要你批准。'}
            <button type="button" className="link" onClick={() => navigate('propolis')}>
              查看治理规则
            </button>
          </p>
        </main>
      ) : (
        <main className="page empty">
          <h2 className="detail-title">还没有决策</h2>
          <p className="muted">Bot 意见不一致，或事情必须由你拍板时，会在这里表态。</p>
          <button
            type="button"
            className="button button-primary"
            onClick={() => setProposing(true)}
          >
            发起决策
          </button>
        </main>
      )}
      {proposing && (
        <ProposeDecision
          hive={hive}
          dispatch={dispatch}
          onClose={() => {
            setProposing(false);
            setSelectedId(undefined);
          }}
        />
      )}
    </>
  );
}
