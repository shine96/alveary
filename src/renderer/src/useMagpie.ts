import type { MagpieStatus } from '@shared/magpie';
import { useCallback, useEffect, useState } from 'react';

const POLL_MS = 15_000;

/** `null` 表示还没有拿到第一次结果。 */
export function useMagpie() {
  const [status, setStatus] = useState<MagpieStatus | null>(null);

  const refresh = useCallback(async () => {
    setStatus(await window.alveary.magpieStatus());
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { status, refresh };
}
