import { type Access, accessOf } from '@shared/access';
import { canRun, RUNTIMES } from '@shared/agents';
import type { Bee, Hive } from '@shared/hive';
import type { Provider } from '@shared/providers';
import type { Session } from '@shared/session';
import { leadOf, TEAM_MODES } from '@shared/team';
import { useState } from 'react';
import { Modal } from '../../components/Modal';
import type { Dispatch } from '../../useHives';
import { Composer } from './Composer';
import { SessionLog } from './SessionLog';

interface ChatViewProps {
  hive: Hive;
  /** 省略时是和整个团队对话。 */
  bee?: Bee | undefined;
  sessions: Session[];
  providers: Provider[];
  dispatch: Dispatch;
  /** 项目里没有 Bot 时用。 */
  onAddBee?(): void;
}

function Intro({ hive, bee }: { hive: Hive; bee: Bee | undefined }) {
  if (bee) {
    // 不在项目里，直接和 Bot 对话。
    const solo = hive.id === bee.id;
    const runtime = RUNTIMES.find((candidate) => candidate.id === bee.runtimeId);
    return (
      <>
        <h2>{solo ? `和 ${bee.name} 聊聊` : `交代给 ${bee.name} 一件事`}</h2>
        <p className="muted">
          {canRun(runtime)
            ? solo
              ? '可以提问，也可以交代工作。它做的文件放在自己的工作文件夹里。'
              : '它会在项目文件夹里执行，其他 Bot 不参与。'
            : `${runtime?.name} 还没有接入，请点上方的名字，在详情里换成别的代理。`}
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

export function ChatView({ hive, bee, sessions, providers, dispatch, onAddBee }: ChatViewProps) {
  const threadId = bee?.id ?? hive.id;
  const [clearing, setClearing] = useState(false);
  const [opening, setOpening] = useState(false);
  const setAccess = (access: Access) =>
    dispatch({ type: 'access.set', hiveId: hive.id, threadId, access });
  const session = sessions.find((candidate) => candidate.threadId === threadId);

  const working = session?.running
    ? (bee ? [bee] : hive.bees).filter((one) => one.status === 'running')
    : [];

  if (hive.bees.length === 0) {
    return (
      <main className="page empty">
        <h2 className="detail-title">先选择 Bot</h2>
        <p className="muted">让一个或几个 Bot 加入项目，它们可以一起干活。</p>
        <button type="button" className="button button-primary" onClick={onAddBee}>
          选择 Bot
        </button>
      </main>
    );
  }

  return (
    <main className="content chat">
      {session && session.items.length > 0 ? (
        <SessionLog
          key={threadId}
          hive={hive}
          items={session.items}
          working={working}
          showNames={!bee}
        />
      ) : (
        <div className="chat-intro">
          <Intro hive={hive} bee={bee} />
        </div>
      )}
      <Composer
        key={`${hive.id}/${threadId}`}
        hiveId={hive.id}
        threadId={threadId}
        placeholder={`${
          bee ? `${hive.id === bee.id ? '发消息' : '交代'}给 ${bee.name}` : '交代给团队'
        }，输入 / 添加文件、图片或使用 skill`}
        running={session?.running ?? false}
        access={accessOf(hive, threadId)}
        inProject={hive.id !== bee?.id}
        onAccess={(access) => {
          if (access === 'full') setOpening(true);
          else void setAccess(access);
        }}
        // 单个 Bot 的模型在它的详情里设置。
        providers={bee ? undefined : providers}
        {...(session?.items.length ? { onClear: () => setClearing(true) } : {})}
      />
      {opening && (
        <Modal
          title="允许完全访问？"
          submitLabel="允许完全访问"
          danger
          onSubmit={async () => (await setAccess('full')) !== null}
          onClose={() => setOpening(false)}
        >
          <p>
            在这段对话里，{bee ? bee.name : '团队里的 Bot'}
            可以修改和删除这台电脑上的文件、运行任何命令，不再问你。一直有效，直到你改回来。
          </p>
          <p className="muted">
            对外发送、花钱仍会先问你，密码和钥匙串仍然禁止，但命令里藏着的这类操作不一定认得出来。规则里禁止的事也仍然禁止。
          </p>
        </Modal>
      )}
      {clearing && (
        <Modal
          title="清空这段对话？"
          submitLabel="清空对话"
          danger
          onSubmit={async () => (await window.alveary.clearSession(hive.id, threadId)) === null}
          onClose={() => setClearing(false)}
        >
          <p>聊天内容会从 Alveary 里删除，不能恢复，下次会从头开始聊。Bot 做好的文件不受影响。</p>
        </Modal>
      )}
    </main>
  );
}
