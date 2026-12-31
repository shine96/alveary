import type { BeeProfile } from '@shared/hive';
import { useState } from 'react';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';
import { BotBasics } from './BotFields';

const BLANK: BeeProfile = {
  name: '',
  instructions: '',
  icon: 'compass',
  runtimeId: 'claude-code',
  model: '',
};

interface CreateBotProps {
  dispatch: Dispatch;
  onCreated(botId: string): Promise<void> | void;
  onClose(): void;
}

export function CreateBot({ dispatch, onCreated, onClose }: CreateBotProps) {
  const [profile, setProfile] = useState(BLANK);

  async function create() {
    const botId = await dispatch({ type: 'bot.create', profile });
    if (botId) await onCreated(botId);
    return botId !== null;
  }

  return (
    <Modal title="新建 Bot" submitLabel="新建 Bot" onSubmit={create} onClose={onClose}>
      <BotBasics
        profile={profile}
        onChange={(patch) => setProfile({ ...profile, ...patch })}
        rows={5}
        hint="模型、思考程度和代理用默认的。之后点对话顶部的名字，可以在详情里换。"
      />
    </Modal>
  );
}
