import { RUNTIMES } from '@shared/agents';
import type { Bee, Hive } from '@shared/hive';
import { BeeGlyph } from '../../components/BeeGlyph';
import type { Navigate } from '../../routes';

interface BeeHeaderProps {
  hive: Hive;
  bee: Bee;
  navigate: Navigate;
}

/** 在项目里和一个 Bot 单独对话时的页头。 */
export function BeeHeader({ hive, bee, navigate }: BeeHeaderProps) {
  const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);
  return (
    <header className="pane-header pane-header-single">
      <div className="hive-title">
        <BeeGlyph icon={bee.icon} />
        <div className="shrink">
          <h1 className="ellipsis">{bee.name}</h1>
          <p className="muted small ellipsis">
            在“{hive.name}”里单独对话，{runtime?.name}
          </p>
        </div>
        <span className="actions push">
          <button type="button" className="button" onClick={() => navigate('chat')}>
            回到项目
          </button>
          {!hive.sample && (
            <button type="button" className="button" onClick={() => navigate('bot', bee.id)}>
              Bot 详情
            </button>
          )}
        </span>
      </div>
    </header>
  );
}
