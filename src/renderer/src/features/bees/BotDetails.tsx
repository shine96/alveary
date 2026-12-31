import type { BeeProfile, Bot, Hive } from '@shared/hive';
import type { Provider } from '@shared/providers';
import { type FormEvent, useState } from 'react';
import { Modal } from '../../components/Modal';
import { SettingsGroup } from '../../components/SettingsGroup';
import type { Dispatch } from '../../useHives';
import { statusLabel } from '../hive/status';
import { BotFields } from './BotFields';

interface BotDetailsProps {
  bot: Bot;
  hives: Hive[];
  providers: Provider[];
  dispatch: Dispatch;
  hidden: boolean;
  /** 在某个项目里和它单独对话。 */
  onChat(hiveId: string): void;
  onClose(): void;
}

/** 对话右侧的 Bot 详情。Bot 不属于项目，可以同时加入几个项目。 */
export function BotDetails({
  bot,
  hives,
  providers,
  dispatch,
  hidden,
  onChat,
  onClose,
}: BotDetailsProps) {
  // 只记改过的部分，没改的跟着数据走：用户可能同时在外面改 SOUL.md。
  const [changes, setChanges] = useState<Partial<BeeProfile>>({});
  const [removing, setRemoving] = useState(false);
  const { name, instructions, icon, runtimeId, model, effort } = bot;
  const saved: BeeProfile = { name, instructions, icon, runtimeId, model, effort };
  const profile = { ...saved, ...changes };
  const dirty = (Object.keys(saved) as (keyof BeeProfile)[]).some(
    (key) => profile[key] !== saved[key],
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await dispatch({ type: 'bot.update', botId: bot.id, profile })) setChanges({});
  }

  function setMember(hive: Hive, member: boolean) {
    const others = hive.bees.map((bee) => bee.id).filter((id) => id !== bot.id);
    const beeIds = member ? [...others, bot.id] : others;
    void dispatch({ type: 'hive.setBees', hiveId: hive.id, beeIds });
  }

  return (
    <>
      <aside id="bot-details" className="detail bot-details" aria-label="Bot 详情" hidden={hidden}>
        <div className="hive-title">
          <h2 className="detail-title">详情</h2>
          <button type="button" className="button push" onClick={onClose}>
            收起
          </button>
        </div>
        <form className="bot-form" onSubmit={save}>
          <BotFields
            profile={profile}
            providers={providers}
            onChange={(patch) => setChanges({ ...changes, ...patch })}
          />
          <div className="actions bot-save">
            {dirty && (
              <button type="button" className="button" onClick={() => setChanges({})}>
                放弃修改
              </button>
            )}
            <button type="submit" className="button button-primary" disabled={!dirty}>
              保存
            </button>
          </div>
        </form>
        <SettingsGroup id="bot-projects" title="项目">
          {hives.length === 0 && (
            <p className="rule muted">还没有项目。新建项目后，可以让它加入。</p>
          )}
          {hives.map((hive) => {
            const member = hive.bees.find((bee) => bee.id === bot.id);
            return (
              <div key={hive.id} className="rule">
                <span className="shrink">
                  <strong>{hive.name}</strong>
                  <span className="muted small block ellipsis">
                    {member ? `${statusLabel(hive, member)}，${member.activity}` : '没有加入'}
                  </span>
                </span>
                <span className="actions">
                  {member && (
                    <button type="button" className="button" onClick={() => onChat(hive.id)}>
                      在项目里对话
                    </button>
                  )}
                  <button type="button" className="button" onClick={() => setMember(hive, !member)}>
                    {member ? '移出项目' : '加入项目'}
                  </button>
                </span>
              </div>
            );
          })}
        </SettingsGroup>
        <div className="actions">
          <button
            type="button"
            className="button"
            onClick={() => void window.alveary.revealFolder(bot.id)}
          >
            显示工作文件夹
          </button>
          <button
            type="button"
            className="button"
            onClick={() => void window.alveary.revealSoul(bot.id)}
          >
            显示 SOUL.md
          </button>
          <button type="button" className="button" onClick={() => setRemoving(true)}>
            删除 Bot
          </button>
        </div>
      </aside>
      {removing && (
        <Modal
          title={`删除 ${bot.name}？`}
          submitLabel="删除 Bot"
          danger
          onSubmit={async () => (await dispatch({ type: 'bot.remove', botId: bot.id })) !== null}
          onClose={() => setRemoving(false)}
        >
          <p>
            它会从所有项目里移出，正在做的工作会停下，SOUL.md
            会一起删除，不能恢复。它的工作文件夹里有文件时会保留。发过的消息和投过的票会保留，只给它用的记忆会停用。
          </p>
        </Modal>
      )}
    </>
  );
}
