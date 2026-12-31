import { RUNTIMES } from '@shared/agents';
import type { Bot } from '@shared/hive';
import { BeeGlyph } from '../../components/BeeGlyph';
import { Tabs } from '../../components/Tabs';
import { BOT_VIEWS, type BotViewId, type Navigate } from '../../routes';

interface BotHeaderProps {
  bot: Bot;
  view: BotViewId;
  navigate: Navigate;
}

/** 一个 Bot 的页头，下面是对话或详情。 */
export function BotHeader({ bot, view, navigate }: BotHeaderProps) {
  const runtime = RUNTIMES.find((candidate) => candidate.id === bot.runtimeId);
  return (
    <header className="pane-header">
      <div className="hive-title">
        <BeeGlyph icon={bot.icon} />
        <div className="shrink">
          <h1 className="ellipsis">{bot.name}</h1>
          <p className="muted small ellipsis">
            {bot.role}，{runtime?.name}
          </p>
        </div>
        <button
          type="button"
          className="button push"
          onClick={() => void window.alveary.revealFolder(bot.id)}
        >
          显示工作文件夹
        </button>
      </div>
      <Tabs
        label="Bot 页面"
        tabs={BOT_VIEWS}
        current={view}
        onSelect={(next) => navigate(next, bot.id)}
      />
    </header>
  );
}
