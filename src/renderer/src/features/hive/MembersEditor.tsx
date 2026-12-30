import type { Bot, Hive } from '@shared/hive';
import { useState } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';

interface MembersEditorProps {
  hive: Hive;
  bots: Bot[];
  dispatch: Dispatch;
  /** 新建一个 Bot 并加入这个项目。 */
  onCreateBot(): void;
  onClose(): void;
}

export function MembersEditor({ hive, bots, dispatch, onCreateBot, onClose }: MembersEditorProps) {
  const [chosen, setChosen] = useState(hive.bees.map((bee) => bee.id));
  const toggle = (id: string) =>
    setChosen(chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id]);

  return (
    <Modal
      title={`“${hive.name}”的 Bot`}
      submitLabel="保存"
      onSubmit={async () =>
        (await dispatch({ type: 'hive.setBees', hiveId: hive.id, beeIds: chosen })) !== null
      }
      onClose={onClose}
    >
      <p className="muted">勾选在这个项目里干活的 Bot。移出后，它在这个项目里的工作会停下。</p>
      <div className="rules member-list">
        {bots.map((bot) => (
          <label key={bot.id} className="rule">
            <span className="runtime shrink">
              <BeeGlyph icon={bot.icon} />
              <span className="shrink">
                <strong>{bot.name}</strong>
                <span className="muted small block ellipsis">{bot.role}</span>
              </span>
            </span>
            <input
              type="checkbox"
              checked={chosen.includes(bot.id)}
              onChange={() => toggle(bot.id)}
            />
          </label>
        ))}
      </div>
      <button type="button" className="link member-create" onClick={onCreateBot}>
        新建一个 Bot 并加入
      </button>
    </Modal>
  );
}
