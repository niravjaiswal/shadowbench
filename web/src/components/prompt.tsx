import { Fragment, useMemo, type ReactNode } from 'react';
import { diffLines, diffWordsWithSpace } from 'diff';
import { cx } from '../lib/format';

/** Highlight {{vars}}, <xml tags> and markdown headers. */
export function highlight(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\{\{\s*[\w.-]+\s*\}\})|(<\/?[a-z_][\w-]*>)|(^#{1,6} .*$)/gim;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<span key={k++} className="tok-var">{m[1]}</span>);
    else if (m[2]) out.push(<span key={k++} className="tok-tag">{m[2]}</span>);
    else if (m[3]) out.push(<span key={k++} className="tok-head">{m[3]}</span>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function PromptView({ text, className, empty = '(empty)' }: { text: string; className?: string; empty?: string }) {
  return <div className={cx('prompt-text', !text && 'italic text-faint', className)}>{text ? highlight(text) : empty}</div>;
}

export function PromptBlock({ label, text, className, right }: { label: string; text: string; className?: string; right?: ReactNode }) {
  return (
    <div className={cx('border border-line bg-bg', className)}>
      <div className="flex items-center justify-between border-b border-line bg-surface-2 px-3 py-1.5">
        <span className="eyebrow">{label}</span>
        {right}
      </div>
      <PromptView text={text} className="max-h-[420px] overflow-auto px-3 py-2.5" />
    </div>
  );
}

/** Word-level inline diff, or side-by-side line diff. */
export function PromptDiff({ before, after, mode = 'split', labels = ['Canonical', 'Shadow'] }: { before: string; after: string; mode?: 'split' | 'inline'; labels?: [string, string] }) {
  const words = useMemo(() => diffWordsWithSpace(before, after), [before, after]);
  const lines = useMemo(() => diffLines(before, after), [before, after]);
  const stats = useMemo(() => {
    let add = 0;
    let del = 0;
    for (const p of words) {
      const n = p.value.trim() ? p.value.trim().split(/\s+/).length : 0;
      if (p.added) add += n;
      else if (p.removed) del += n;
    }
    return { add, del };
  }, [words]);

  if (before === after)
    return (
      <div className="border border-line bg-bg px-3 py-2.5">
        <div className="mb-2 text-[11px] text-faint">No changes — identical to canonical.</div>
        <PromptView text={after} />
      </div>
    );

  if (mode === 'inline')
    return (
      <div className="border border-line bg-bg">
        <div className="flex items-center gap-3 border-b border-line bg-surface-2 px-3 py-1.5 font-mono text-[11px] text-faint">
          <span className="text-good num">+{stats.add} words</span>
          <span className="text-bad num">−{stats.del} words</span>
        </div>
        <div className="prompt-text max-h-[520px] overflow-auto px-3 py-2.5">
          {words.map((p, i) => (
            <span key={i} className={cx(p.added && 'diff-add', p.removed && 'diff-del')}>
              {highlight(p.value)}
            </span>
          ))}
        </div>
      </div>
    );

  // split: align by line chunks
  const leftRows: ReactNode[] = [];
  const rightRows: ReactNode[] = [];
  lines.forEach((p, i) => {
    const node = <Fragment key={i}>{highlight(p.value)}</Fragment>;
    if (p.added) rightRows.push(<div key={`r${i}`} className="diff-add -mx-1 px-1">{node}</div>);
    else if (p.removed) leftRows.push(<div key={`l${i}`} className="diff-del -mx-1 px-1">{node}</div>);
    else {
      leftRows.push(<div key={`l${i}`}>{node}</div>);
      rightRows.push(<div key={`r${i}`}>{highlight(p.value)}</div>);
    }
  });
  return (
    <div className="grid grid-cols-2 gap-3">
      {[leftRows, rightRows].map((rows, k) => (
        <div key={k} className="border border-line bg-bg">
          <div className="flex items-center justify-between border-b border-line bg-surface-2 px-3 py-1.5">
            <span className="eyebrow">{labels[k]}</span>
            {k === 1 && (
              <span className="font-mono text-[11px] text-faint">
                <span className="text-good num">+{stats.add}</span> / <span className="text-bad num">−{stats.del}</span> words
              </span>
            )}
          </div>
          <div className="prompt-text max-h-[520px] overflow-auto px-3 py-2.5">{rows}</div>
        </div>
      ))}
    </div>
  );
}

/** Two-part prompt (system + user) diff. */
export function FullPromptDiff({ a, b, mode, labels }: { a: { systemPrompt: string; userTemplate: string }; b: { systemPrompt: string; userTemplate: string }; mode: 'split' | 'inline'; labels?: [string, string] }) {
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1.5 eyebrow">System</div>
        <PromptDiff before={a.systemPrompt} after={b.systemPrompt} mode={mode} labels={labels} />
      </div>
      <div>
        <div className="mb-1.5 eyebrow">User template</div>
        <PromptDiff before={a.userTemplate} after={b.userTemplate} mode={mode} labels={labels} />
      </div>
    </div>
  );
}
