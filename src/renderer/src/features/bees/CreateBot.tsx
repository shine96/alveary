import type { BeeProfile, Bot } from '@shared/hive';
import type { Provider } from '@shared/providers';
import { useState } from 'react';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';
import { BotFields } from './BotFields';
import { TEMPLATES } from './templates';

const BLANK: BeeProfile = {
  name: '',
  instructions: '',
  icon: 'compass',
  runtimeId: 'claude-code',
  model: '',
};

interface CreateBotProps {
  bots: Bot[];
  providers: Provider[];
  dispatch: Dispatch;
  onCreated(botId: string): Promise<void> | void;
  onClose(): void;
}

export function CreateBot({ bots, providers, dispatch, onCreated, onClose }: CreateBotProps) {
  const [profile, setProfile] = useState(BLANK);
  const change = (patch: Partial<BeeProfile>) => setProfile({ ...profile, ...patch });

  function applyTemplate(template: (typeof TEMPLATES)[number]) {
    // 重名时自动编号，省得用户自己改。
    const taken = new Set(bots.map((existing) => existing.name));
    let name = template.name;
    for (let number = 2; taken.has(name); number += 1) name = `${template.name}-${number}`;
    change({ name, icon: template.icon, instructions: template.instructions });
  }

  async function create() {
    const botId = await dispatch({ type: 'bot.create', profile });
    if (botId) await onCreated(botId);
    return botId !== null;
  }

  return (
    <Modal title="新建 Bot" submitLabel="新建 Bot" onSubmit={create} onClose={onClose}>
      <BotFields profile={profile} providers={providers} onChange={change} rows={7}>
        <div className="template-row">
          <span className="muted small">用内建角色填写</span>
          {TEMPLATES.map((template) => (
            <button
              key={template.name}
              type="button"
              className="button"
              onClick={() => applyTemplate(template)}
            >
              {template.label}
            </button>
          ))}
        </div>
      </BotFields>
    </Modal>
  );
}
