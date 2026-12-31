import type { Bee, Hive } from '@shared/hive';
import type { SessionItem } from '@shared/session';
import { useEffect, useRef } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import { nameOf } from '../../format';
import { Answer } from './Answer';
import { Thinking, ThinkingMark } from './Thinking';

const ACT = { assign: '派给', claim: '认领', tell: '告诉' };
const TOOL_STATE = { running: '执行中', done: '完成', failed: '没成功', denied: '未执行' };

interface ItemProps {
  hive: Hive;
  item: SessionItem;
  onGrow(): void;
}

function Item({ hive, item, onGrow }: ItemProps) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="bubble">
          {item.skill && <span className="tag">/{item.skill}</span>}
          {item.thumbnails.length > 0 && (
            <span className="attachments">
              {item.thumbnails.map((thumbnail, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 发出后不会再变。
                <img key={index} src={thumbnail} alt={`第 ${index + 1} 张图片`} />
              ))}
            </span>
          )}
          {item.files && (
            <span className="attachments">
              {item.files.map((file, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 发出后不会再变。
                <span key={index} className="tag">
                  {file}
                </span>
              ))}
            </span>
          )}
          {item.text && <p className="prose">{item.text}</p>}
        </div>
      );
    case 'team':
      return (
        <div className="team-line">
          <strong className="small">
            {ACT[item.act]}
            {item.act !== 'claim' && ` ${nameOf(hive, item.to)}`}
          </strong>
          <p className="prose">{item.text}</p>
        </div>
      );
    case 'agent':
      return <Answer text={item.text} writing={!!item.writing} onGrow={onGrow} />;
    case 'thinking':
      return <Thinking item={item} />;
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
          <span className={`muted small nowrap ${item.state === 'running' ? 'shimmer' : ''}`}>
            {TOOL_STATE[item.state]}
          </span>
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

interface SessionLogProps {
  hive: Hive;
  items: SessionItem[];
  /** 参与这个对话、正在执行的 Bot。 */
  working: Bee[];
  /** 多个 Bot 一起工作时，标出每一段是谁说的。 */
  showNames: boolean;
}

export function SessionLog({ hive, items, working, showNames }: SessionLogProps) {
  const log = useRef<HTMLDivElement>(null);
  /** 用户往上翻看时不跟着滚动。 */
  const following = useRef(true);
  const last = items.at(-1);
  const lastId = last?.id;
  const sent = last?.kind === 'user';

  // 自己发出消息后总是回到底部。
  useEffect(() => {
    if (lastId && sent) following.current = true;
  }, [lastId, sent]);

  const follow = () => {
    if (log.current && following.current) log.current.scrollTop = log.current.scrollHeight;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: 内容变化时滚到底部。
  useEffect(follow, [items, working.length]);

  // 正在写回答、显示思考过程或执行工具的，那一行已经在动了。
  const quiet = working.filter(
    (bee) =>
      !items.some(
        (item) =>
          item.kind !== 'user' &&
          item.beeId === bee.id &&
          (item.kind === 'agent'
            ? item.writing
            : (item.kind === 'thinking' || item.kind === 'tool') && item.state === 'running'),
      ),
  );

  return (
    <div
      ref={log}
      className="session-log"
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
        following.current = scrollHeight - scrollTop - clientHeight < 60;
      }}
    >
      {items.map((item, index) => {
        const speaker = item.kind === 'user' ? null : item.beeId;
        const previous = items[index - 1];
        const changed = !previous || previous.kind === 'user' || previous.beeId !== speaker;
        const bee = hive.bees.find((candidate) => candidate.id === speaker);
        return (
          <div key={item.id} className="log-item">
            {showNames && speaker && changed && (
              <p className="speaker">
                {bee && <BeeGlyph icon={bee.icon} />}
                <strong>{nameOf(hive, speaker)}</strong>
              </p>
            )}
            <Item hive={hive} item={item} onGrow={follow} />
          </div>
        );
      })}
      {quiet.length > 0 && (
        <div className="log-item" role="status">
          {quiet.map((bee) => (
            <p key={bee.id} className="speaker">
              {showNames && (
                <>
                  <BeeGlyph icon={bee.icon} />
                  <strong>{bee.name}</strong>
                </>
              )}
              <ThinkingMark />
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
