import type { Hive } from '@shared/hive';
import type { SessionItem } from '@shared/session';
import { useEffect, useRef } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import { nameOf } from '../../format';

const ACT = { assign: '派给', claim: '认领', tell: '告诉' };
const TOOL_STATE = { running: '执行中', done: '完成', failed: '没成功', denied: '未执行' };

function Item({ hive, item }: { hive: Hive; item: SessionItem }) {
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

interface SessionLogProps {
  hive: Hive;
  items: SessionItem[];
  /** 多个 Bot 一起工作时，标出每一段是谁说的。 */
  showNames: boolean;
}

export function SessionLog({ hive, items, showNames }: SessionLogProps) {
  const end = useRef<HTMLDivElement>(null);
  const count = items.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在新增内容时滚到底部。
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [count]);

  return (
    <div className="session-log">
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
            <Item hive={hive} item={item} />
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}
