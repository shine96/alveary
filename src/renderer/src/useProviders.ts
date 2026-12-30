import type { Provider, ProviderDraft, SaveProviderResult } from '@shared/providers';
import { useCallback, useEffect, useState } from 'react';

export interface Providers {
  /** `null` 表示还在读取。 */
  list: Provider[] | null;
  /** 返回失败原因，成功时是 `null`。 */
  save(draft: ProviderDraft): Promise<string | null>;
  remove(id: string): Promise<string | null>;
}

export function useProviders(): Providers {
  const [list, setList] = useState<Provider[] | null>(null);
  useEffect(() => void window.alveary.listProviders().then(setList), []);

  const apply = useCallback((result: SaveProviderResult) => {
    if (!result.ok) return result.message;
    setList(result.providers);
    return null;
  }, []);
  const save = useCallback(
    async (draft: ProviderDraft) => apply(await window.alveary.saveProvider(draft)),
    [apply],
  );
  const remove = useCallback(
    async (id: string) => apply(await window.alveary.removeProvider(id)),
    [apply],
  );
  return { list, save, remove };
}
