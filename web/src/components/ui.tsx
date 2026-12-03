import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { ArrowDownRight, ArrowUpRight, Loader2, Minus, X } from 'lucide-react';
import { cx } from '../lib/format';

// ------------------------------------------------------------------ Button
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
};
/** Square buttons. Primary is an ink slab (black in light, bone in dark). */
export function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 border font-normal transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap select-none',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-9 px-4 text-[13.5px]',
        variant === 'primary' && 'border-ink bg-ink text-on-ink hover:opacity-85',
        variant === 'secondary' && 'border-line-strong bg-surface text-fg hover:border-fg',
        variant === 'ghost' && 'border-transparent text-muted hover:text-fg hover:bg-surface-2',
        variant === 'danger' && 'border-line-strong text-bad hover:border-bad hover:bg-bad/5',
        className,
      )}
    >
      {loading ? <Loader2 className="size-3.5 animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Type
export const Eyebrow = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('eyebrow', className)}>{children}</div>;

/** Page title block: mono eyebrow, regular-weight display title, muted subtitle. */
export function PageHeader({ eyebrow, title, subtitle, actions, className }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cx('mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5', className)}>
      <div className="min-w-0">
        {eyebrow && <Eyebrow className="mb-2.5">{eyebrow}</Eyebrow>}
        <h1 className="display text-[34px] text-fg">{title}</h1>
        {subtitle && <div className="mt-2 max-w-2xl text-[13.5px] text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

// ------------------------------------------------------------------ Card
/** Square panel with a hairline border; `framed` adds corner ticks. */
export function Card({ className, children, title, subtitle, actions, pad = true, eyebrow, framed }: { className?: string; children: ReactNode; title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; pad?: boolean; eyebrow?: ReactNode; framed?: boolean }) {
  return (
    <section className={cx('border border-line bg-surface', framed && 'frame', className)}>
      {(title || actions || eyebrow) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
          <div className="min-w-0">
            {eyebrow && <Eyebrow className="mb-1">{eyebrow}</Eyebrow>}
            {title && <h3 className="text-[15px] font-normal tracking-[-0.01em] text-fg">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx(pad && 'px-4 pb-4', !title && !actions && !eyebrow && pad && 'pt-4')}>{children}</div>
    </section>
  );
}

/** Near-black mono panel for config, snippets and logs. */
export function Terminal({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('terminal', className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--term-line)] px-3.5 py-2">
          <div className="flex items-center gap-2 text-[10.5px] font-medium tracking-[0.08em] uppercase">
            <span className="size-1.5 bg-solar" />
            <span className="t-muted">{title}</span>
          </div>
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ Badge
export function Badge({ children, tone = 'neutral', className, title }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'good' | 'bad' | 'warn' | 'sim' | 'solar'; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1 rounded-[4px] px-1.5 py-[3px] text-[11px] font-normal leading-none whitespace-nowrap border',
        tone === 'neutral' && 'bg-surface-2 text-muted border-transparent',
        tone === 'accent' && 'bg-accent-soft text-accent border-transparent',
        tone === 'good' && 'bg-good/10 text-good border-transparent',
        tone === 'bad' && 'bg-bad/10 text-bad border-transparent',
        tone === 'warn' && 'bg-warn/12 text-warn border-transparent',
        tone === 'solar' && 'bg-solar text-on-solar border-transparent',
        tone === 'sim' && 'stripes bg-surface text-muted border-line-strong font-mono font-medium uppercase tracking-[0.08em] text-[9.5px]',
        className,
      )}
    >
      {children}
    </span>
  );
}

export const SimBadge = ({ className }: { className?: string }) => (
  <Badge tone="sim" className={className} title="Outputs come from the built-in simulator, not real model calls.">
    Simulated
  </Badge>
);

// ------------------------------------------------------------------ Tabs
/** Mono uppercase tabs with an ink underline on the active one. */
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (t: T) => void; className?: string }) {
  return (
    <div className={cx('flex items-center gap-5 overflow-x-auto border-b border-line', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            '-mb-px flex items-center gap-1.5 border-b py-2.5 font-mono text-[11px] font-medium tracking-[0.07em] whitespace-nowrap uppercase transition-colors',
            value === t.id ? 'border-fg text-fg' : 'border-transparent text-faint hover:text-fg',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className={cx('px-1 text-[10px] num', value === t.id ? 'hl' : 'bg-surface-2 text-muted')}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Pill-free segmented control: warm-gray fill marks the active option. */
export function Segmented<T extends string>({ options, value, onChange, size = 'sm' }: { options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex gap-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={cx(
            'rounded-[5px] px-2.5 transition-colors',
            size === 'sm' ? 'h-7 text-[12.5px]' : 'h-8 text-[13.5px]',
            value === o.id ? 'bg-[var(--tab)] text-fg' : 'text-faint hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({ open, onClose, title, children, footer, width = 'max-w-2xl' }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[var(--overlay)] p-4 pt-[6vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('fade-in frame w-full border border-line-strong bg-surface shadow-[0_24px_60px_-20px_rgba(0,0,0,0.35)]', width)}>
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-[17px] font-normal tracking-[-0.01em]">{title}</h2>
          <button onClick={onClose} className="p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">
            <X className="size-4" />
          </button>
        </header>
        <div className="max-h-[72vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, width = 'w-[min(920px,94vw)]' }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[var(--overlay)]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className={cx('fade-in flex h-full flex-col border-l border-line-strong bg-surface shadow-[0_0_60px_-20px_rgba(0,0,0,0.4)]', width)}>
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="min-w-0 text-[17px] font-normal tracking-[-0.01em]">{title}</div>
          <button onClick={onClose} className="p-1 text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close">
            <X className="size-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>
  );
}

// ------------------------------------------------------------------ Form bits
export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="eyebrow">{label}</span>
        {hint && <span className="text-[11px] text-faint">{hint}</span>}
      </div>
      {children}
    </label>
  );
}

export const inputCls = 'border border-line-strong bg-surface px-3 py-2 text-[13.5px] text-fg placeholder:text-faint hover:border-faint focus:border-fg transition-colors';

/** Full width unless the caller sets a width class (avoids w-full vs w-56 fights). */
const fullUnless = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full');

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, fullUnless(props.className), 'h-9 py-0', props.className)} />;
}
export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(inputCls, fullUnless(props.className), 'prompt-text min-h-24 resize-y', props.className)} />;
}
export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(inputCls, fullUnless(className), 'h-9 py-0 pr-8', className)}>
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm text-fg">
      <span className={cx('relative inline-block h-[18px] w-8 border transition-colors', checked ? 'border-ink bg-solar' : 'border-line-strong bg-surface-2')}>
        <span className={cx('absolute top-[2px] size-3 transition-all', checked ? 'left-[16px] bg-[#0c0a08]' : 'left-[2px] bg-faint')} />
      </span>
      {label}
    </button>
  );
}

export function Checkbox({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <input
      type="checkbox"
      disabled={disabled}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="size-4 cursor-pointer accent-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
    />
  );
}

// ------------------------------------------------------------------ misc
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-4 animate-spin text-muted', className)} />;
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="frame flex flex-col items-center justify-center border border-line px-6 py-14 text-center">
      {icon && <div className="mb-3 text-faint">{icon}</div>}
      <div className="text-[17px] font-normal tracking-[-0.01em]">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-8 text-sm text-muted">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBox({ error }: { error: string }) {
  return <div className="border-l-2 border-bad bg-bad/8 px-3 py-2 text-sm text-bad">{error}</div>;
}

/** Signed delta with an arrow. `goodWhen` sets which direction is green. Color is reinforced by icon. */
export function Delta({ value, format, goodWhen = 'up', className, neutralBelow = 0.0005 }: { value: number | null | undefined; format: (v: number) => string; goodWhen?: 'up' | 'down'; className?: string; neutralBelow?: number }) {
  if (value === null || value === undefined || Number.isNaN(value)) return <span className={cx('text-faint', className)}>—</span>;
  const neutral = Math.abs(value) < neutralBelow;
  const good = neutral ? null : goodWhen === 'up' ? value > 0 : value < 0;
  const Icon = neutral ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cx('inline-flex items-center gap-0.5 num', neutral ? 'text-muted' : good ? 'text-good' : 'text-bad', className)}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2.5} />
      {format(value)}
    </span>
  );
}

export function Tooltip({ content, children, className }: { content: ReactNode; children: ReactNode; className?: string }) {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  return (
    <span
      ref={ref}
      className={cx('relative inline-flex', className)}
      onMouseEnter={() => {
        const r = ref.current?.getBoundingClientRect();
        if (r) setPos({ x: r.left + r.width / 2, y: r.top });
        setShow(true);
      }}
      onMouseLeave={() => setShow(false)}
    >
      {children}
      {show && (
        <span
          className="pointer-events-none fixed z-[60] max-w-xs -translate-x-1/2 -translate-y-full bg-ink px-2.5 py-1.5 text-xs text-on-ink shadow-xl"
          style={{ left: pos.x, top: pos.y - 6 }}
        >
          {content}
        </span>
      )}
    </span>
  );
}

export function Stat({ label, value, sub, delta, className, hint }: { label: ReactNode; value: ReactNode; sub?: ReactNode; delta?: ReactNode; className?: string; hint?: ReactNode }) {
  return (
    <div className={cx('border border-line bg-surface px-4 pt-3 pb-3.5', className)}>
      <div className="eyebrow flex items-center gap-1">
        {label}
        {hint && (
          <Tooltip content={<span className="normal-case tracking-normal">{hint}</span>}>
            <span className="cursor-help text-faint">ⓘ</span>
          </Tooltip>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <div className="display text-[28px] tnum">{value}</div>
        {delta}
      </div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Progress({ value, className, tone = 'accent' }: { value: number; className?: string; tone?: 'accent' | 'good' | 'bad' }) {
  return (
    <div className={cx('h-1 w-full overflow-hidden bg-line', className)}>
      <div className={cx('h-full transition-[width] duration-300', tone === 'accent' ? 'bg-fg' : tone === 'good' ? 'bg-good' : 'bg-bad')} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  );
}

/** Legend key: variant swatch + label in text color (identity never by color alone). */
export function VariantKey({ variant, label }: { variant: 'baseline' | 'shadow'; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      {variant === 'baseline' ? <span className="size-2.5 rounded-full border-[1.5px] border-base bg-surface" /> : <span className="size-2.5 rounded-full bg-shadow" />}
      {label ?? (variant === 'baseline' ? 'Same prompt' : 'Shadow prompt')}
    </span>
  );
}
