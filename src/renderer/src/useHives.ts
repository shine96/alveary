import type { Bot, Hive, HiveAction } from '@shared/hive';
import { createContext, useCallback, useEffect, useState } from 'react';

/** 执行一项改动。成功时返回受影响的项目或 Bot 的 id，失败时返回 `null`，原因放进 `NoticeContext`。 */
export type Dispatch = (action: HiveAction) => Promise<string | null>;

export const NoticeContext = createContext<string | null>(null);

export function useHives() {
  /** `null` 表示还在读取。 */
  const [hives, setHives] = useState<Hive[] | null>(null);
  const [bots, setBots] = useState<Bot[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => window.alveary.onHivesChanged(setHives), []);

  useEffect(() => {
    void window.alveary.loadHives().then((snapshot) => {
      setHives(snapshot.hives);
      setBots(snapshot.bots);
      if (snapshot.corruptBackup) {
        setNotice(`项目数据读不出来，已重新开始。原文件保存在 ${snapshot.corruptBackup}`);
      }
    });
  }, []);

  // 用户可能切出去改了 SOUL.md，回来时重新读。
  useEffect(() => {
    const reload = () =>
      void window.alveary.loadHives().then((snapshot) => {
        setHives(snapshot.hives);
        setBots(snapshot.bots);
      });
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, []);

  const dispatch = useCallback<Dispatch>(async (action) => {
    const result = await window.alveary.dispatch(action);
    if (!result.ok) {
      setNotice(result.message);
      return null;
    }
    setNotice(null);
    setHives(result.hives);
    setBots(result.bots);
    return result.id;
  }, []);

  const dismissNotice = useCallback(() => setNotice(null), []);

  return { hives, bots, dispatch, notice, dismissNotice };
}
