import type { BeeProfile, Bot, Hive } from '@shared/hive';
import type { Provider } from '@shared/providers';
import { type FormEvent, useState } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import { Modal } from '../../components/Modal';
import { SettingsGroup } from '../../components/SettingsGroup';
import type { Dispatch } from '../../useHives';
import { statusLabel } from '../hive/status';
import { BotFields } from './BotFields';

interface BotViewProps {
  bot: Bot;
  hives: Hive[];
  providers: Provider[];
  dispatch: Dispatch;
  /** 在某个项目里和它单独对话。 */
  onChat(hiveId: string): void;
}

/** 一个 Bot 的详情。Bot 不属于项目，可以同时加入几个项目。 */
export function BotView({ bot, hives, providers, dispatch, onChat }: BotViewProps) {
  // 只记改过的部分，没改的跟着数据走：用户可能同时在外面改 SOUL.md。
  const [changes, setChanges] = useState<Partial<BeeProfile>>({});
  const [removing, setRemoving] = useState(false);
  const { name, instructions, icon, runtimeId, model } = bot;
  const saved: BeeProfile = { name, instructions, icon, runtimeId, model };
  const profile = { ...saved, ...changes };
  const dirty = (Object.keys(saved) as (keyof BeeProfile)[]).some(
    (key) => profile[key] !== saved[key],
  );
  const projects = hives.filter((hive) => !hive.sample);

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
    <div className="pane">
      <header className="pane-header pane-header-single">
        <div className="hive-title">
          <BeeGlyph icon={bot.icon} />
          <h1 className="ellipsis">{bot.name}</h1>
          <span className="actions push">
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
          </span>
        </div>
      </header>
      <main className="page">
        <form className="bot-form" onSubmit={save}>
          <BotFields
            profile={profile}
            providers={providers}
            onChange={(patch) => setChanges({ ...changes, ...patch })}
            rows={9}
          />
          <div className="modal-actions">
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
          {projects.length === 0 && (
            <p className="rule muted">还没有项目。新建项目后，可以让它加入。</p>
          )}
          {projects.map((hive) => {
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
                      单独对话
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
      </main>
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
            会一起删除，不能恢复。发过的消息和投过的票会保留，只给它用的记忆会停用。
          </p>
        </Modal>
      )}
    </div>
  );
}
