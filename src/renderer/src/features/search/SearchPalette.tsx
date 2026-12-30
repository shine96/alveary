import type { Bot, Hive } from '@shared/hive';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import type { Navigate } from '../../routes';
import { type SearchResult, search } from './match';

interface SearchPaletteProps {
  hive: Hive | undefined;
  bots: Bot[];
  onNavigate: Navigate;
  onClose(): void;
}

export function SearchPalette({ hive, bots, onNavigate, onClose }: SearchPaletteProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const results = search(hive, bots, query);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function open(result: SearchResult) {
    onNavigate(result.view, result.itemId);
    onClose();
  }

  function onKeyDown(event: KeyboardEvent) {
    // 输入法选词时的回车和方向键不归我们管。
    if (event.nativeEvent.isComposing || results.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = (active + step + results.length) % results.length;
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = results[active];
      if (result) open(result);
    }
  }

  return (
    <dialog
      ref={ref}
      className="modal palette"
      aria-label="搜索"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={results.length > 0 ? `${listId}-${active}` : undefined}
        aria-label="搜索"
        placeholder={hive ? `在“${hive.name}”里搜索` : '搜索页面'}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div id={listId} role="listbox" aria-label="结果" className="palette-list">
        {results.length === 0 && <p className="muted list-empty">没有匹配的内容。</p>}
        {results.map((result, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: 键盘操作由输入框统一处理。
          <div
            key={result.key}
            id={`${listId}-${index}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            className="palette-item"
            onMouseMove={() => setActive(index)}
            onClick={() => open(result)}
          >
            <span className="muted small palette-group">{result.group}</span>
            <strong className="nowrap">{result.title}</strong>
            <span className="muted ellipsis">{result.detail}</span>
          </div>
        ))}
      </div>
    </dialog>
  );
}
