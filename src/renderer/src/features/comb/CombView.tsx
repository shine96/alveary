import type { Hive, Memory } from '@shared/hive';
import { useState } from 'react';
import { Filters } from '../../components/Filters';
import { Modal } from '../../components/Modal';
import { formatTime, nameOf } from '../../format';
import type { Dispatch } from '../../useHives';
import { matches } from '../search/match';
import { KINDS, kindLabel } from './labels';
import { MemoryEditor } from './MemoryEditor';

const FILTERS: { value: Memory['kind'] | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  ...KINDS,
];

interface CombViewProps {
  hive: Hive;
  dispatch: Dispatch;
  initialId: string | undefined;
}

export function CombView({ hive, dispatch, initialId }: CombViewProps) {
  const [filter, setFilter] = useState<Memory['kind'] | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(initialId);
  const [dialog, setDialog] = useState<'add' | 'edit' | 'remove' | null>(null);
  const closeDialog = () => setDialog(null);

  const visible = hive.memories
    .filter(
      (memory) =>
        (filter === 'all' || memory.kind === filter) &&
        matches(query, memory.title, memory.body, memory.source, nameOf(hive, memory.author)),
    )
    .reverse();
  const current = visible.find((memory) => memory.id === selectedId) ?? visible[0];
  const scopeLabel = (memory: Memory) =>
    memory.scope === 'hive' ? '整个项目' : `只给 ${nameOf(hive, memory.scope)}`;

  return (
    <>
      <main className="content">
        <header className="content-header">
          <div className="page-header">
            <h1>
              Comb <small>记忆库</small>
            </h1>
            <button
              type="button"
              className="button button-primary"
              onClick={() => setDialog('add')}
            >
              添加记忆
            </button>
          </div>
          <div className="page-header">
            <Filters
              label="记忆类型"
              options={FILTERS}
              value={filter}
              onChange={(next) => setFilter(next)}
            />
            <input
              type="search"
              className="search-input"
              aria-label="搜索记忆"
              placeholder="搜索记忆"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </header>
        <div className="content-list">
          {visible.length === 0 && (
            <p className="muted list-empty">
              {hive.memories.length === 0
                ? '还没有记忆。写下 Bot 每次都该知道的事，例如规则或已经定下的结论。'
                : '没有匹配的记忆。换个词，或看看其他类型。'}
            </p>
          )}
          {visible.map((memory) => (
            <button
              key={memory.id}
              type="button"
              className="row"
              aria-pressed={memory === current}
              onClick={() => setSelectedId(memory.id)}
            >
              <span className="row-main">
                <strong>{memory.title}</strong>
                <span className="muted small">
                  {nameOf(hive, memory.author)}，{formatTime(memory.at)}
                </span>
              </span>
              <span className="row-side">
                <span className="tag tag-quiet">
                  {memory.enabled ? kindLabel(memory.kind) : '已停用'}
                </span>
                <span className="muted small">{scopeLabel(memory)}</span>
              </span>
            </button>
          ))}
        </div>
      </main>
      {current && (
        <aside className="detail" aria-label="记忆详情">
          <h2 className="detail-title">{current.title}</h2>
          {current.body && <p className="prose">{current.body}</p>}
          <dl className="facts">
            <dt>类型</dt>
            <dd>{kindLabel(current.kind)}</dd>
            <dt>来源</dt>
            <dd>{current.source || '没有填写'}</dd>
            <dt>记录者</dt>
            <dd>{nameOf(hive, current.author)}</dd>
            <dt>谁能用</dt>
            <dd>{scopeLabel(current)}</dd>
          </dl>
          <div className="actions actions-fill">
            <button type="button" className="button" onClick={() => setDialog('edit')}>
              编辑
            </button>
            <button
              type="button"
              className="button"
              onClick={() =>
                void dispatch({
                  type: 'memory.setEnabled',
                  hiveId: hive.id,
                  memoryId: current.id,
                  enabled: !current.enabled,
                })
              }
            >
              {current.enabled ? '停用' : '启用'}
            </button>
            <button type="button" className="button" onClick={() => setDialog('remove')}>
              删除
            </button>
          </div>
          {!current.enabled && <p className="muted small">已停用，Bot 不会使用这条记忆。</p>}
        </aside>
      )}
      {dialog === 'add' && <MemoryEditor hive={hive} dispatch={dispatch} onClose={closeDialog} />}
      {dialog === 'edit' && current && (
        <MemoryEditor hive={hive} memory={current} dispatch={dispatch} onClose={closeDialog} />
      )}
      {dialog === 'remove' && current && (
        <Modal
          title="删除这条记忆？"
          submitLabel="删除记忆"
          danger
          onSubmit={async () =>
            (await dispatch({
              type: 'memory.remove',
              hiveId: hive.id,
              memoryId: current.id,
            })) !== null
          }
          onClose={closeDialog}
        >
          <p>“{current.title}”会被永久删除。只是暂时不想用的话，可以停用它。</p>
        </Modal>
      )}
    </>
  );
}
