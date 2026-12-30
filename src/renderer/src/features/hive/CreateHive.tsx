import { useState } from 'react';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';

interface CreateHiveProps {
  dispatch: Dispatch;
  onCreated(hiveId: string): void;
  onClose(): void;
}

export function CreateHive({ dispatch, onCreated, onClose }: CreateHiveProps) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [missingFolder, setMissingFolder] = useState(false);

  async function pickFolder() {
    const picked = await window.alveary.pickFolder();
    if (!picked) return;
    setFolder(picked);
    setMissingFolder(false);
    if (!name.trim()) setName((picked.split(/[/\\]/).pop() ?? '').slice(0, 60));
  }

  async function create() {
    if (!folder) {
      setMissingFolder(true);
      return false;
    }
    const hiveId = await dispatch({ type: 'hive.create', name, folder });
    if (hiveId) onCreated(hiveId);
    return hiveId !== null;
  }

  return (
    <Modal title="新建项目" submitLabel="新建项目" onSubmit={create} onClose={onClose}>
      <Field label="项目名称">
        <input
          required
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="field">
        <span className="field-label">项目目录</span>
        <div className="folder">
          <span className={folder ? 'mono ellipsis' : 'muted'} title={folder ?? undefined}>
            {folder ?? '还没选择'}
          </span>
          <button type="button" className="button push" onClick={() => void pickFolder()}>
            选择目录
          </button>
        </div>
        {missingFolder ? (
          <span className="error small" role="alert">
            先选择项目目录，再新建项目。
          </span>
        ) : (
          <span className="muted small">Bot 会在这个目录里工作。</span>
        )}
      </div>
    </Modal>
  );
}
