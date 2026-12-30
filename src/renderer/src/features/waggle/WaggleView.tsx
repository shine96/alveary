import type { Hive, WaggleMessage } from '@shared/hive';
import { isAsking } from '@shared/quorum';
import { type FormEvent, useState } from 'react';
import { Filters } from '../../components/Filters';
import { formatTime, nameOf } from '../../format';
import type { Navigate } from '../../routes';
import type { Dispatch } from '../../useHives';

type Filter = 'all' | 'asking' | 'handoff' | 'conclusion';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'asking', label: '等我处理' },
  { value: 'handoff', label: '交接' },
  { value: 'conclusion', label: '结论' },
];

function describe(message: WaggleMessage, asking: boolean): { label: string; className: string } {
  if (asking) return { label: '等我处理', className: 'tag tag-ask' };
  switch (message.kind) {
    case 'ask':
      return { label: '已处理', className: 'tag tag-quiet' };
    case 'handoff':
      return { label: '交接', className: 'tag' };
    case 'conclusion':
      return { label: '结论', className: 'tag tag-ok' };
    case 'note':
      return { label: '留言', className: 'tag tag-quiet' };
  }
}

interface WaggleViewProps {
  hive: Hive;
  dispatch: Dispatch;
  navigate: Navigate;
  initialId: string | undefined;
}

export function WaggleView({ hive, dispatch, navigate, initialId }: WaggleViewProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState(initialId);
  const [to, setTo] = useState('hive');
  const [text, setText] = useState('');

  const asking = (message: WaggleMessage) => isAsking(message, hive.decisions);
  // 最近的在前。
  const visible = hive.waggle
    .filter(
      (message) =>
        filter === 'all' || (filter === 'asking' ? asking(message) : message.kind === filter),
    )
    .reverse();
  const current = visible.find((message) => message.id === selectedId) ?? visible[0];

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    if (await dispatch({ type: 'waggle.post', hiveId: hive.id, to, text })) {
      setText('');
      setFilter('all');
      setSelectedId(undefined);
    }
  }

  return (
    <>
      <main className="content">
        <header className="content-header">
          <h1>
            Waggle <small>蜂群通信</small>
          </h1>
          <Filters
            label="消息类型"
            options={FILTERS}
            value={filter}
            onChange={(next) => setFilter(next)}
          />
        </header>
        <div className="content-list">
          {visible.length === 0 && (
            <p className="muted list-empty">
              {hive.waggle.length === 0 ? 'Bot 之间的交接和结论会显示在这里。' : '没有这一类消息。'}
            </p>
          )}
          {visible.map((message) => {
            const kind = describe(message, asking(message));
            return (
              <button
                key={message.id}
                type="button"
                className="row row-message"
                aria-pressed={message === current}
                onClick={() => setSelectedId(message.id)}
              >
                <time className="muted small" dateTime={message.at}>
                  {formatTime(message.at)}
                </time>
                <span className="row-main">
                  <strong>
                    {nameOf(hive, message.from)} → {nameOf(hive, message.to)}
                  </strong>
                  <span className="clamp">{message.text}</span>
                </span>
                <span className={kind.className}>{kind.label}</span>
              </button>
            );
          })}
        </div>
        <form className="composer" onSubmit={send}>
          <select aria-label="发给谁" value={to} onChange={(event) => setTo(event.target.value)}>
            <option value="hive">整个蜂巢</option>
            {hive.bees.map((bee) => (
              <option key={bee.id} value={bee.id}>
                {bee.name}
              </option>
            ))}
          </select>
          <input
            aria-label="消息"
            placeholder="留言会记在这里。要让 Bot 执行工作，请用会话"
            maxLength={4000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="button button-primary" disabled={!text.trim()}>
            发送
          </button>
        </form>
      </main>
      {current && (
        <aside className="detail" aria-label="消息详情">
          <div>
            <h2 className="detail-title">
              {nameOf(hive, current.from)} → {nameOf(hive, current.to)}
            </h2>
            <span className="muted small">
              {describe(current, asking(current)).label}，{formatTime(current.at)}
            </span>
          </div>
          <p className="prose">{current.text}</p>
          {current.basis && (
            <dl className="facts">
              <dt>依据</dt>
              <dd>{current.basis}</dd>
            </dl>
          )}
          {current.decisionId && (
            <button
              type="button"
              className={asking(current) ? 'button button-confirm' : 'button'}
              onClick={() => navigate('quorum', current.decisionId)}
            >
              {asking(current) ? '去处理' : '查看决策'}
            </button>
          )}
          {hive.bees.some((bee) => bee.id === current.from) && (
            <button type="button" className="button" onClick={() => navigate('bees', current.from)}>
              查看 {nameOf(hive, current.from)}
            </button>
          )}
        </aside>
      )}
    </>
  );
}
