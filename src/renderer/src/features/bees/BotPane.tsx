import type { Bee, Bot, Hive } from '@shared/hive';
import type { Provider } from '@shared/providers';
import type { Session } from '@shared/session';
import { useState } from 'react';
import { BeeGlyph } from '../../components/BeeGlyph';
import type { Dispatch } from '../../useHives';
import { ChatView } from '../sessions/ChatView';
import { BotDetails } from './BotDetails';

interface BotPaneProps {
  bot: Bot;
  /** 对话所在的项目。直接和 Bot 对话时，是只有它自己的空间。 */
  hive: Hive;
  bee: Bee;
  hives: Hive[];
  sessions: Session[];
  providers: Provider[];
  dispatch: Dispatch;
  /** 在某个项目里和它单独对话。 */
  onChat(hiveId: string): void;
  /** 在项目里单独对话时才有。 */
  onLeave?(): void;
}

/** 和一个 Bot 的对话。点顶部的名字，在右侧打开详情。 */
export function BotPane({
  bot,
  hive,
  bee,
  hives,
  sessions,
  providers,
  dispatch,
  onChat,
  onLeave,
}: BotPaneProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pane">
      <header className="pane-header pane-header-single">
        <div className="hive-title">
          <button
            type="button"
            className="bot-name shrink"
            aria-expanded={open}
            aria-controls="bot-details"
            onClick={() => setOpen(!open)}
          >
            <BeeGlyph icon={bot.icon} />
            <h1 className="ellipsis">{bot.name}</h1>
            <span className="muted small nowrap">{open ? '收起详情' : '详情'}</span>
          </button>
          {onLeave && (
            <>
              <span className="muted small ellipsis">在“{hive.name}”里单独对话</span>
              <button type="button" className="button push nowrap" onClick={onLeave}>
                回到项目
              </button>
            </>
          )}
        </div>
      </header>
      <div className="pane-body">
        <ChatView
          hive={hive}
          bee={bee}
          sessions={sessions}
          providers={providers}
          dispatch={dispatch}
        />
        {/* 收起时只是隐藏，没保存的修改还在。 */}
        <BotDetails
          bot={bot}
          hives={hives}
          providers={providers}
          dispatch={dispatch}
          hidden={!open}
          onChat={onChat}
          onClose={() => setOpen(false)}
        />
      </div>
    </div>
  );
}
