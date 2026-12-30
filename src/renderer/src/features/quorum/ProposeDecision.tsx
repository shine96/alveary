import type { Hive } from '@shared/hive';
import { useState } from 'react';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';

interface ProposeDecisionProps {
  hive: Hive;
  dispatch: Dispatch;
  onClose(): void;
}

export function ProposeDecision({ hive, dispatch, onClose }: ProposeDecisionProps) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [needsUser, setNeedsUser] = useState(true);

  return (
    <Modal
      title="发起决策"
      submitLabel="发起决策"
      onSubmit={async () =>
        (await dispatch({
          type: 'decision.propose',
          hiveId: hive.id,
          title,
          detail,
          needsUser,
        })) !== null
      }
      onClose={onClose}
    >
      <Field label="要决定什么">
        <input
          required
          maxLength={120}
          placeholder="例如 采纳定价方案 B"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      <Field label="说明（可不填）">
        <textarea
          rows={4}
          maxLength={2000}
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={needsUser}
          onChange={(event) => setNeedsUser(event.target.checked)}
        />
        <span>
          Bot 同意后仍要我批准
          <span className="muted small block">涉及合规、花钱或对外发送的事，请保持勾选。</span>
        </span>
      </label>
    </Modal>
  );
}
