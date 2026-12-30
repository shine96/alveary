import type { Session } from '@shared/session';
import { useEffect, useState } from 'react';

/** 一个蜂巢里团队和各个 Bot 的对话，随主进程推送更新。 */
export function useSessions(hiveId: string | undefined): Session[] {
  const [sessions, setSessions] = useState<Session[]>([]);

  useEffect(() => {
    setSessions([]);
    if (!hiveId) return;
    let current = true;
    const received = new Set<string>();
    const unsubscribe = window.alveary.onSessionChanged((changed) => {
      if (changed.hiveId !== hiveId) return;
      received.add(changed.threadId);
      setSessions((all) => [...all.filter((one) => one.threadId !== changed.threadId), changed]);
    });
    void window.alveary.listSessions(hiveId).then((list) => {
      // 读取期间推来的更新比这份列表更新，保留推来的。
      if (current) {
        setSessions((all) => [...all, ...list.filter((one) => !received.has(one.threadId))]);
      }
    });
    return () => {
      current = false;
      unsubscribe();
    };
  }, [hiveId]);

  return sessions;
}
