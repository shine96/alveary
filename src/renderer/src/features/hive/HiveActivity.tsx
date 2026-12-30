import type { Hive } from '@shared/hive';

const PLACES: Record<string, string> = { quorum: 'Quorum', comb: 'Comb' };

export function HiveActivity({ hive }: { hive: Hive }) {
  const nameOf = (id: string) => hive.bees.find((bee) => bee.id === id)?.name ?? PLACES[id] ?? id;

  return (
    <aside className="activity" aria-label="蜂群动态">
      <section className="card">
        <h2 className="card-title">
          Waggle <small>蜂群通信</small>
        </h2>
        {hive.waggle.map((message) => (
          <article key={message.id} className={message.needsUser ? 'message is-asking' : 'message'}>
            <header>
              <strong>
                {nameOf(message.from)} → {nameOf(message.to)}
              </strong>
              <time className="muted">{message.at}</time>
            </header>
            <p>{message.text}</p>
          </article>
        ))}
      </section>
      {hive.quorum && (
        <section className="card">
          <h2 className="card-title">
            Quorum <small>决策共识</small>
            <span className="tag push">
              {hive.quorum.agreed} / {hive.quorum.total} 同意
            </span>
          </h2>
          <div className="card-body">
            <strong>{hive.quorum.title}</strong>
            <p className="muted">{hive.quorum.note}</p>
          </div>
        </section>
      )}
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
