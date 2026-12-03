import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { PROVIDER_LABEL } from './format';
import type { HealthInfo, ModelConfig } from '../../../shared/types';

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const d = await fn();
      if (my === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (my === seq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

export interface AppCtx {
  models: ModelConfig[];
  health: HealthInfo | null;
  reloadModels: () => Promise<void>;
  modelById: (id: string) => ModelConfig | undefined;
  toast: (msg: string, kind?: 'ok' | 'err' | 'info') => void;
}

export const AppContext = createContext<AppCtx>({
  models: [],
  health: null,
  reloadModels: async () => {},
  modelById: () => undefined,
  toast: () => {},
});

export const useApp = () => useContext(AppContext);

/** Provider display name; the gateway uses whatever GATEWAY_NAME the server reports. */
export function useProviderLabel() {
  const { health } = useApp();
  return (p: string) => health?.providers.find((x) => x.provider === p)?.label ?? PROVIDER_LABEL[p] ?? p;
}

export function useLocalStorage<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  }, [key, v]);
  return [v, setV] as const;
}
