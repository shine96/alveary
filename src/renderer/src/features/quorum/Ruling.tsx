import type { Decision } from '@shared/hive';
import type { DecisionStatus } from '@shared/quorum';
import { type FormEvent, useState } from 'react';

interface RulingProps {
  decision: Decision;
  status: DecisionStatus;
  onRule(choice: 'approved' | 'rejected', note: string): Promise<unknown>;
  onReopen(): Promise<unknown>;
}

/** 用户对一项决策的批准、附条件批准、否决和撤回。 */
export function Ruling({ decision, status, onRule, onReopen }: RulingProps) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');

  if (decision.ruling) {
    const { choice, note: condition } = decision.ruling;
    return (
      <section className="banner">
        <div>
          <strong>{choice === 'approved' ? '你已批准' : '你已否决'}</strong>
          {condition && <p className="prose">条件：{condition}</p>}
        </div>
        <button type="button" className="button push" onClick={() => void onReopen()}>
          撤回决定
        </button>
      </section>
    );
  }
  if (status === 'passed' || status === 'rejected') return null;

  async function approveWithNote(event: FormEvent) {
    event.preventDefault();
    await onRule('approved', note);
    setAdding(false);
    setNote('');
  }

  return (
    <section className={status === 'waiting' ? 'ruling ruling-ask' : 'ruling'}>
      <strong>{status === 'waiting' ? '等你批准' : 'Bot 还在表态，你也可以直接决定'}</strong>
      <div className="actions">
        <button
          type="button"
          className="button button-confirm"
          onClick={() => void onRule('approved', '')}
        >
          批准
        </button>
        <button
          type="button"
          className="button"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          附条件批准
        </button>
        <button type="button" className="button" onClick={() => void onRule('rejected', '')}>
          否决
        </button>
      </div>
      {adding && (
        <form className="actions" onSubmit={approveWithNote}>
          <input
            required
            className="grow"
            aria-label="条件"
            placeholder="例如 跨境客户除外"
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <button type="submit" className="button" disabled={!note.trim()}>
            按此条件批准
          </button>
        </form>
      )}
    </section>
  );
}
