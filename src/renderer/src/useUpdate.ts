import type { UpdateState } from '@shared/update';
import { useEffect, useState } from 'react';

export function useUpdate(): UpdateState {
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  useEffect(() => {
    let pushed = false;
    const unsubscribe = window.alveary.onUpdateChanged((next) => {
      pushed = true;
      setState(next);
    });
    void window.alveary.getUpdate().then((current) => {
      if (!pushed) setState(current);
    });
    return unsubscribe;
  }, []);
  return state;
}
