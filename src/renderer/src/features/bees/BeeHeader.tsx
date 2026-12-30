import { RUNTIMES } from '@shared/agents';
import type { Bee, Hive } from '@shared/hive';
import type { Provider } from '@shared/providers';
import { useState } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';
import { BeeEditor } from './BeeEditor';

interface BeeHeaderProps {
  hive: Hive;
  bee: Bee;
  providers: Provider[];
  dispatch: Dispatch;
}

export function BeeHeader({ hive, bee, providers, dispatch }: BeeHeaderProps) {
  const [dialog, setDialog] = useState<'edit' | 'remove' | null>(null);
  const closeDialog = () => setDialog(null);
  const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);

  return (
    <header className="pane-header pane-header-single">
      <div className="hive-title">
        <BeeGlyph icon={bee.icon} />
        <div className="shrink">
          <h1 className="ellipsis">{bee.name}</h1>
          <p className="muted small ellipsis">
            {hive.name}，{bee.role}，{runtime?.name}
          </p>
        </div>
        <span className="actions push">
          <button type="button" className="button" onClick={() => setDialog('edit')}>
            编辑 Bot
          </button>
          {!hive.sample && (
            <button
              type="button"
              className="button"
              onClick={() => void window.alveary.revealSoul(bee.id)}
            >
              显示 SOUL.md
            </button>
          )}
          <button type="button" className="button" onClick={() => setDialog('remove')}>
            移除
          </button>
        </span>
      </div>
      {dialog === 'edit' && (
        <BeeEditor
          hive={hive}
          bee={bee}
          providers={providers}
          dispatch={dispatch}
          onClose={closeDialog}
        />
      )}
      {dialog === 'remove' && (
        <Modal
          title={`移除 ${bee.name}？`}
          submitLabel="移除 Bot"
          danger
          onSubmit={async () =>
            (await dispatch({ type: 'bee.remove', hiveId: hive.id, beeId: bee.id })) !== null
          }
          onClose={closeDialog}
        >
          <p>
            它正在做的工作会停下，SOUL.md
            会一起删除。发过的消息和投过的票会保留，只给它用的记忆会停用。
          </p>
        </Modal>
      )}
    </header>
  );
}
