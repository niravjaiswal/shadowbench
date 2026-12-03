import { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, FlaskConical, Gauge, KeyRound, LayoutDashboard, Moon, PlayCircle, Sun } from 'lucide-react';
import type { HealthInfo, ModelConfig } from '../../shared/types';
import { api } from './api';
import { AppContext } from './lib/hooks';
import { cx } from './lib/format';
import { href, useRoute, type Route } from './lib/router';
import Home from './pages/Home';
import Suites from './pages/Suites';
import SuiteDetail from './pages/SuiteDetail';
import Runs from './pages/Runs';
import RunView from './pages/RunView';
import Models from './pages/Models';
import Providers from './pages/Providers';

const NAV: { route: Route; label: string; icon: typeof Gauge; match: Route['name'][] }[] = [
  { route: { name: 'home' }, label: 'Overview', icon: LayoutDashboard, match: ['home'] },
  { route: { name: 'suites' }, label: 'Suites', icon: FlaskConical, match: ['suites', 'suite'] },
  { route: { name: 'runs' }, label: 'Runs', icon: PlayCircle, match: ['runs', 'run'] },
  { route: { name: 'models' }, label: 'Models', icon: Boxes, match: ['models'] },
  { route: { name: 'providers' }, label: 'Providers', icon: KeyRound, match: ['providers'] },
];

interface ToastMsg {
  id: number;
  msg: string;
  kind: 'ok' | 'err' | 'info';
}

export default function App() {
  const route = useRoute();
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'light');

  const reloadModels = useCallback(async () => {
    setModels(await api.models());
  }, []);
  useEffect(() => {
    void reloadModels();
    api.health().then(setHealth).catch(() => setHealth(null));
  }, [reloadModels]);

  const toast = useCallback((msg: string, kind: ToastMsg['kind'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3200);
  }, []);

  const ctx = useMemo(() => {
    const map = new Map(models.map((m) => [m.id, m]));
    return { models, health, reloadModels, modelById: (id: string) => map.get(id), toast };
  }, [models, health, reloadModels, toast]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('sb-theme', next);
    setTheme(next);
  };

  const live = health?.providers.filter((p) => p.provider !== 'simulated' && p.configured) ?? [];

  return (
    <AppContext.Provider value={ctx}>
      <div className="flex h-full flex-col">
        <a href={href({ name: 'providers' })} className="ticker flex h-[30px] shrink-0 items-center justify-center gap-3 px-4 hover:opacity-90">
          {health === null ? (
            <span className="opacity-60">Connecting…</span>
          ) : live.length ? (
            <>
              <span className="size-1.5 bg-[#4fc274]" />
              <span>Live providers · {live.map((p) => p.label).join(' · ')}</span>
              <span className="opacity-50">Simulator stays available for dry runs</span>
            </>
          ) : (
            <>
              <span className="size-1.5 bg-current opacity-80" />
              <span>Simulated mode · outputs come from the built-in simulator</span>
              <span className="opacity-50">Connect a gateway or provider key to evaluate real models ↗</span>
            </>
          )}
        </a>
        <div className="flex min-h-0 flex-1">
          <aside className="sticky top-0 flex w-[228px] shrink-0 flex-col border-r border-line bg-surface-2">
            <a href="#/" className="flex items-center gap-2.5 px-5 pt-5 pb-6">
              <Logo />
              <div className="leading-none">
                <div className="text-[17px] tracking-[-0.02em]">ShadowBench</div>
                <div className="eyebrow mt-1.5 text-[9.5px]">Shadow prompt evals</div>
              </div>
            </a>
            <div className="eyebrow px-5 pb-2 text-faint">Workspace</div>
            <nav className="flex flex-col">
              {NAV.map((n, i) => {
                const active = n.match.includes(route.name);
                return (
                  <a
                    key={n.label}
                    href={href(n.route)}
                    className={cx(
                      'group relative flex items-center gap-3 border-y border-transparent px-5 py-[7px] text-[13.5px] transition-colors',
                      active ? 'border-line bg-surface text-fg' : 'text-muted hover:text-fg',
                    )}
                  >
                    {active && <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-solar" />}
                    <span className={cx('font-mono text-[10px] num', active ? 'text-fg' : 'text-faint')}>{String(i + 1).padStart(2, '0')}</span>
                    <n.icon className="size-[15px]" strokeWidth={1.6} />
                    {n.label}
                  </a>
                );
              })}
            </nav>
            <div className="mt-auto space-y-1 p-3">
              <a href={href({ name: 'providers' })} className="block border border-line bg-surface px-3 py-2.5 text-xs hover:border-line-strong">
                <div className="eyebrow flex items-center gap-1.5">
                  <span className={cx('size-1.5', live.length ? 'bg-good' : 'bg-warn')} />
                  {live.length ? 'Live providers' : 'Simulated mode'}
                </div>
                <div className="mt-1.5 leading-snug text-muted">{live.length ? live.map((p) => p.label).join(', ') : 'No API keys found. Add one to evaluate real models.'}</div>
              </a>
              <button onClick={toggleTheme} className="flex w-full items-center gap-2 px-2 py-1.5 text-xs text-muted hover:text-fg">
                {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
                {theme === 'dark' ? 'Light theme' : 'Dark theme'}
              </button>
            </div>
          </aside>
          <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
            <div className="mx-auto max-w-[1320px] px-10 pt-8 pb-16">
              {route.name === 'home' && <Home />}
              {route.name === 'suites' && <Suites />}
              {route.name === 'suite' && <SuiteDetail key={route.id} id={route.id} tab={route.tab} />}
              {route.name === 'runs' && <Runs />}
              {route.name === 'run' && <RunView key={route.id} id={route.id} tab={route.tab} />}
              {route.name === 'models' && <Models />}
              {route.name === 'providers' && <Providers />}
            </div>
          </main>
        </div>
      </div>
      <div className="fixed right-4 bottom-4 z-[70] flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'fade-in flex max-w-sm items-start gap-2.5 border bg-surface px-3.5 py-2.5 text-[13px] shadow-[0_16px_40px_-16px_rgba(0,0,0,0.35)]',
              t.kind === 'err' ? 'border-bad/50 text-bad' : 'border-line-strong text-fg',
            )}
          >
            <span className={cx('mt-[5px] size-1.5 shrink-0', t.kind === 'err' ? 'bg-bad' : t.kind === 'info' ? 'bg-faint' : 'bg-solar outline outline-1 outline-fg/30')} />
            {t.msg}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

/** Mark: a filled block (the shadow prompt) offset over an outlined one (the canonical prompt). */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" fill="var(--ink)" />
      <rect x="7" y="9" width="12" height="14" fill="var(--solar)" />
      <rect x="13" y="9" width="12" height="14" fill="none" stroke="var(--on-ink)" strokeWidth="1.5" />
    </svg>
  );
}
