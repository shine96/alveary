import type { SessionItem } from '@shared/session';
import { useEffect, useRef } from 'react';

const TOOL_STATE = { running: '执行中', done: '完成', failed: '没成功', denied: '未执行' };

function Item({ item }: { item: SessionItem }) {
  switch (item.kind) {
    case 'user':
      return <p className="bubble prose">{item.text}</p>;
    case 'agent':
      return <p className="prose">{item.text}</p>;
    case 'error':
      return (
        <p className="modal-error error prose" role="alert">
          {item.text}
        </p>
      );
    case 'tool':
      return (
        <p className="tool-line">
          <span className="mono clamp" title={item.summary}>
            {item.summary}
          </span>
          <span className="muted small nowrap">{TOOL_STATE[item.state]}</span>
        </p>
      );
    case 'approval':
      if (item.state !== 'pending') {
        return (
          <p className="muted small">
            {item.state === 'allowed' ? '你允许了一次' : '没有获准执行'}
          </p>
        );
      }
      return (
        <section className="ruling ruling-ask" aria-label="等你确认">
          <div>
            <strong>等你确认</strong>
            <p className="small">{item.rule}</p>
          </div>
          <pre className="mono approval-detail">{item.summary}</pre>
          <div className="actions">
            <button
              type="button"
              className="button button-confirm"
              onClick={() => void window.alveary.answerApproval(item.id, true)}
            >
              允许一次
            </button>
            <button
              type="button"
              className="button"
              onClick={() => void window.alveary.answerApproval(item.id, false)}
            >
              拒绝
            </button>
          </div>
        </section>
      );
  }
}

export function SessionLog({ items }: { items: SessionItem[] }) {
  const end = useRef<HTMLDivElement>(null);
  const count = items.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在新增内容时滚到底部。
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [count]);

  return (
    <div className="session-log">
      {items.map((item) => (
        <Item key={item.id} item={item} />
      ))}
      <div ref={end} />
    </div>
  );
}
