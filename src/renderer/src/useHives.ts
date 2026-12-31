import type { Bot, Hive, HiveAction } from '@shared/hive';
import type { HivesSnapshot } from '@shared/ipc';
import { createContext, useCallback, useEffect, useState } from 'react';

/** 执行一项改动。成功时返回受影响的项目或 Bot 的 id，失败时返回 `null`，原因放进 `NoticeContext`。 */
export type Dispatch = (action: HiveAction) => Promise<string | null>;

export const NoticeContext = createContext<string | null>(null);

export function useHives() {
  /** `null` 表示还在读取。 */
  const [hives, setHives] = useState<Hive[] | null>(null);
  const [bots, setBots] = useState<Bot[]>([]);
  const [solos, setSolos] = useState<Hive[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const show = useCallback((snapshot: HivesSnapshot) => {
    setHives(snapshot.hives);
    setBots(snapshot.bots);
    setSolos(snapshot.solos);
  }, []);

  useEffect(() => window.alveary.onHivesChanged(show), [show]);

  useEffect(() => {
    void window.alveary.loadHives().then((snapshot) => {
      show(snapshot);
      if (snapshot.corruptBackup) {
        setNotice(`项目数据读不出来，已重新开始。原文件保存在 ${snapshot.corruptBackup}`);
      }
    });
  }, [show]);

  // 用户可能切出去改了 SOUL.md，回来时重新读。
  useEffect(() => {
    const reload = () => void window.alveary.loadHives().then(show);
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [show]);

  const dispatch = useCallback<Dispatch>(
    async (action) => {
      const result = await window.alveary.dispatch(action);
      if (!result.ok) {
        setNotice(result.message);
        return null;
      }
      setNotice(null);
      show(result);
      return result.id;
    },
    [show],
  );

  const dismissNotice = useCallback(() => setNotice(null), []);

  return { hives, bots, solos, dispatch, notice, dismissNotice };
}
