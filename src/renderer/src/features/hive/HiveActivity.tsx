import type { Hive } from '@shared/hive';
import { agreedVotes, isAsking } from '@shared/quorum';
import { formatTime, nameOf } from '../../format';
import type { Navigate } from '../../routes';
import { decisionLabel, decisionTag } from '../quorum/labels';

const RECENT_MESSAGES = 4;

export function HiveActivity({ hive, navigate }: { hive: Hive; navigate: Navigate }) {
  const recent = hive.waggle.slice(-RECENT_MESSAGES);
  const [decision] = hive.decisions;

  return (
    <aside className="activity" aria-label="蜂群动态">
      <section className="card">
        <h2 className="card-title">
          Waggle <small>蜂群通信</small>
          <button type="button" className="link push" onClick={() => navigate('waggle')}>
            看全部
          </button>
        </h2>
        {recent.length === 0 && <p className="card-empty muted">还没有消息。</p>}
        {recent.map((message) => (
          <button
            key={message.id}
            type="button"
            className={isAsking(message, hive.decisions) ? 'message is-asking' : 'message'}
            onClick={() => navigate('waggle', message.id)}
          >
            <span className="message-head">
              <strong>
                {nameOf(hive, message.from)} → {nameOf(hive, message.to)}
              </strong>
              <time className="muted" dateTime={message.at}>
                {formatTime(message.at)}
              </time>
            </span>
            {message.text}
          </button>
        ))}
      </section>
      <section className="card">
        <h2 className="card-title">
          Quorum <small>决策共识</small>
          <button type="button" className="link push" onClick={() => navigate('quorum')}>
            看全部
          </button>
        </h2>
        {decision ? (
          <button type="button" className="message" onClick={() => navigate('quorum', decision.id)}>
            <span className="message-head">
              <strong>{decision.title}</strong>
              <span className={decisionTag(decision)}>{decisionLabel(decision)}</span>
            </span>
            <span className="muted">
              {decision.votes.length > 0
                ? `${agreedVotes(decision)} / ${decision.votes.length} 同意`
                : '没有 Bot 参与表态'}
            </span>
          </button>
        ) : (
          <p className="card-empty muted">还没有决策。</p>
        )}
      </section>
      {hive.honey && (
        <section className="card">
          <h2 className="card-title">
            Honey <small>产出</small>
          </h2>
          <div className="card-body">
            <strong>{hive.honey.title}</strong>
            <ul className="plain-list">
              {hive.honey.sections.map((section) => (
                <li key={section.title}>
                  <span>{section.title}</span>
                  <span className="muted">{section.status}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </aside>
  );
}
