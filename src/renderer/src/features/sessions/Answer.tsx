import { useEffect, useState } from 'react';
import { Markdown } from '../../components/Markdown';
import { nextLength } from './typing';

/** 逐字显示新增的内容。打开页面时已经有的直接显示。 */
function useTyped(text: string): string {
  const [length, setLength] = useState(text.length);
  const shown = Math.min(length, text.length);

  useEffect(() => {
    if (shown >= text.length) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setLength(text.length);
      return;
    }
    const frame = requestAnimationFrame(() => setLength(nextLength(text, shown)));
    return () => cancelAnimationFrame(frame);
  }, [text, shown]);

  return text.slice(0, shown);
}

interface AnswerProps {
  text: string;
  writing: boolean;
  /** 内容变长后调用，用来跟着滚动。 */
  onGrow(): void;
}

/** Bot 的回答。 */
export function Answer({ text, writing, onGrow }: AnswerProps) {
  const typed = useTyped(text);
  const active = writing || typed.length < text.length;

  // biome-ignore lint/correctness/useExhaustiveDependencies: 每多显示一点就通知一次。
  useEffect(onGrow, [typed]);

  return (
    <article className={active ? 'answer answer-writing' : 'answer'} aria-busy={active}>
      <Markdown text={typed} />
    </article>
  );
}
