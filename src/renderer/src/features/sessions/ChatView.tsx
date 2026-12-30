import { RUNTIMES } from '@shared/agents';
import type { Bee, Hive } from '@shared/hive';
import type { MagpieStatus } from '@shared/magpie';
import type { Session } from '@shared/session';
import { leadOf, TEAM_MODES } from '@shared/team';
import { Composer } from './Composer';
import { SessionLog } from './SessionLog';

interface ChatViewProps {
  hive: Hive;
  /** 省略时是和整个团队对话。 */
  bee?: Bee;
  sessions: Session[];
  magpie: MagpieStatus | null;
  onAddBee(): void;
}

function Intro({ hive, bee }: { hive: Hive; bee: Bee | undefined }) {
  if (hive.sample) {
    return <p className="muted">这是示例项目，只用来了解界面，不能执行工作。</p>;
  }
  if (bee) {
    const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);
    return (
      <>
        <h2>交代给 {bee.name} 一件事</h2>
        <p className="muted">
          {runtime?.ready
            ? '它会在项目文件夹里执行，其他 Bot 不参与。'
            : `${runtime?.name} 还没有接入，请先编辑 Bot，换成 Claude Code。`}
        </p>
      </>
    );
  }
  const lead = leadOf(hive);
  return (
    <>
      <h2>交代给团队一件事</h2>
      <p className="muted">
        {TEAM_MODES[hive.mode].label}：{TEAM_MODES[hive.mode].hint}
        {hive.mode === 'orchestrate' && lead && `负责人是 ${lead.name}。`}
      </p>
    </>
  );
}

export function ChatView({ hive, bee, sessions, magpie, onAddBee }: ChatViewProps) {
  const threadId = bee?.id ?? hive.id;
  const session = sessions.find((candidate) => candidate.threadId === threadId);

  if (hive.bees.length === 0) {
    return (
      <main className="page empty">
        <h2 className="detail-title">先添加 Bot</h2>
        <p className="muted">每个 Bot 负责一种角色，例如规划、编码或审查，可以一起干活。</p>
        <button type="button" className="button button-primary" onClick={onAddBee}>
          添加 Bot
        </button>
      </main>
    );
  }

  return (
    <main className="content chat">
      {session && session.items.length > 0 ? (
        <SessionLog key={threadId} hive={hive} items={session.items} showNames={!bee} />
      ) : (
        <div className="chat-intro">
          <Intro hive={hive} bee={bee} />
        </div>
      )}
      <Composer
        key={threadId}
        hiveId={hive.id}
        threadId={threadId}
        placeholder={
          bee ? `交代给 ${bee.name}，输入 / 使用 skill` : '交代给团队，输入 / 使用 skill'
        }
        defaultModel={bee ? bee.model || '默认模型' : '各 Bot 自己的模型'}
        running={session?.running ?? false}
        magpie={magpie}
      />
    </main>
  );
}
