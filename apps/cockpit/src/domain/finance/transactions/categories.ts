import { createSignal, onSettled, type Accessor } from 'solid-js';
import { useFinanceClient } from '@/domain/finance/FinanceClientContext.tsx';
import { getLogger } from '@/domain/finance/log.ts';
import { toAsyncResult } from '@/utils/asyncResult.ts';

export interface CategoriesResource {
  /**
   * Names of all categories, empty until they are loaded. They are only suggestions, so they are loaded in the browser
   * and neither block the form nor show an error.
   */
  names: Accessor<string[]>;
  /** Resolves even if the request fails; the names stay as they are then. */
  reload: () => Promise<void>;
}

export function useCategories(): CategoriesResource {
  const financeClient = useFinanceClient();
  const [names, setNames] = createSignal<string[]>([]);

  const reload = async () => {
    const { value } = await toAsyncResult(
      async () => financeClient.getCategories(),
      (error) => getLogger().error('categories-refresh-failed', {}, error),
    );
    if (value) setNames(value);
  };
  onSettled(() => void reload());

  return { names, reload };
}
