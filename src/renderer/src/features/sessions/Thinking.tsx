import type { SessionItem } from '@shared/session';
import { useEffect, useId, useRef, useState } from 'react';
import { Markdown } from '../../components/Markdown';

/** 三个依次亮起的蜂巢格子。 */
export function ThinkingMark() {
  return (
    <span className="thinking-mark">
      <span className="cells" aria-hidden="true">
        <span className="thinking-cell" />
        <span className="thinking-cell" />
        <span className="thinking-cell" />
      </span>
      <span className="shimmer">Thinking</span>
    </span>
  );
}

/** 思考过程。思考时展开并跟着滚动，结束后收成一行，点开可以再看。 */
export function Thinking({ item }: { item: Extract<SessionItem, { kind: 'thinking' }> }) {
  const running = item.state === 'running';
  /** 用户点过之后听用户的。 */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? running;
  const body = useRef<HTMLDivElement>(null);
  const bodyId = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: 有新内容时滚到底部。
  useEffect(() => {
    if (running && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [running, open, item.text]);

  return (
    <div className="thinking">
      <button
        type="button"
        className="thinking-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setChosen(!open)}
      >
        {running ? <ThinkingMark /> : <span>思考了 {item.seconds} 秒</span>}
        <span className="muted small">{open ? '收起' : '展开'}</span>
      </button>
      {open && (
        <div id={bodyId} ref={body} className="thinking-body">
          <Markdown text={item.text} />
        </div>
      )}
    </div>
  );
}
