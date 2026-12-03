import type { Family } from '../../shared/types.ts';

export type Style = 'plain' | 'xml' | 'markdown';

export interface RewriteOptions {
  style: Style;
  systemHoist: boolean;
  labelEnum: boolean;
  jsonSkeleton: boolean;
  formatLock: boolean;
  fewShot: number; // number of examples
  recency: boolean;
  trimFluff: boolean;
  answerLine: boolean;
}

export interface FamilyProfile {
  family: Family;
  name: string;
  defaults: RewriteOptions;
  /** distilled from public vendor prompting guides; fed to the LLM rewriter */
  guidance: string[];
}

const base: RewriteOptions = {
  style: 'plain',
  systemHoist: true,
  labelEnum: true,
  jsonSkeleton: true,
  formatLock: true,
  fewShot: 0,
  recency: false,
  trimFluff: true,
  answerLine: false,
};

export const PROFILES: Record<Family, FamilyProfile> = {
  anthropic: {
    family: 'anthropic',
    name: 'Claude',
    defaults: { ...base, style: 'xml' },
    guidance: [
      'Separate instructions, context and input with descriptive XML tags (e.g. <instructions>, <ticket>, <output_format>).',
      'Put the role and durable rules in the system prompt; keep the user turn for the input itself.',
      'State the output contract explicitly and positively (what to output), not only what to avoid.',
      'Enumerate the allowed labels or the exact JSON keys; Claude follows explicit schemas closely.',
      'Do not rely on assistant prefill — current Claude models reject it; constrain format through instructions.',
      'Avoid shouting (ALL CAPS, "CRITICAL") — modern Claude models over-index on it.',
    ],
  },
  openai: {
    family: 'openai',
    name: 'GPT',
    defaults: { ...base, style: 'markdown' },
    guidance: [
      'Structure the prompt with Markdown headers (## Role, ## Instructions, ## Output format).',
      'Put instructions in the system/developer message; the user turn carries only the input.',
      'Spell out the output format with a literal skeleton or JSON example.',
      'Be literal and specific; GPT models follow the most recent and most specific instruction.',
    ],
  },
  google: {
    family: 'google',
    name: 'Gemini',
    defaults: { ...base, style: 'markdown', recency: true },
    guidance: [
      'Place the input first and restate the key instruction and output format after the input (recency).',
      'Use clear headers or delimiters between instructions and data.',
      'Give a short explicit output contract; Gemini tends to add preamble without one.',
      'Few-shot examples help Gemini lock formats; keep them consistent in structure.',
    ],
  },
  meta: {
    family: 'meta',
    name: 'Llama',
    defaults: { ...base, style: 'plain', fewShot: 3, recency: true },
    guidance: [
      'Smaller open-weights models benefit most from few-shot examples with the exact output format.',
      'Keep instructions short and imperative; remove pleasantries and long role descriptions.',
      'Enumerate allowed labels and repeat the output contract at the very end of the user turn.',
      'Avoid nested XML; plain delimiters work better.',
    ],
  },
  mistral: {
    family: 'mistral',
    name: 'Mistral',
    defaults: { ...base, style: 'markdown', fewShot: 2 },
    guidance: [
      'Concise system prompt with explicit rules; markdown sections are fine.',
      'Add one or two examples of the exact output format.',
      'Close with a one-line output contract.',
    ],
  },
  deepseek: {
    family: 'deepseek',
    name: 'DeepSeek',
    defaults: { ...base, style: 'markdown', fewShot: 2, recency: true },
    guidance: [
      'Reasoning-tuned: keep the prompt direct; avoid asking it to explain.',
      'Give a JSON skeleton or label list and restate the output contract after the input.',
      'Examples reduce format drift (e.g. stray code fences).',
    ],
  },
  qwen: {
    family: 'qwen',
    name: 'Qwen',
    defaults: { ...base, style: 'markdown', fewShot: 2 },
    guidance: ['Markdown structure, explicit label list or schema, short examples, output contract at the end.'],
  },
  xai: {
    family: 'xai',
    name: 'Grok',
    defaults: { ...base, style: 'markdown' },
    guidance: ['Direct instructions with markdown sections and an explicit output contract.'],
  },
  generic: {
    family: 'generic',
    name: 'Generic',
    defaults: { ...base, style: 'markdown', fewShot: 1 },
    guidance: ['Clear sections, explicit output contract, one example.'],
  },
};

/** Candidate option sets for shadow search: profile default + structured perturbations. */
export function searchCandidates(family: Family, hasExamples: boolean, max = 8): RewriteOptions[] {
  const d = PROFILES[family]?.defaults ?? PROFILES.generic.defaults;
  const styles: Style[] = ['xml', 'markdown', 'plain'];
  const out: RewriteOptions[] = [d];
  const push = (o: RewriteOptions) => {
    if (!out.some((x) => JSON.stringify(x) === JSON.stringify(o))) out.push(o);
  };
  for (const s of styles) push({ ...d, style: s });
  push({ ...d, recency: !d.recency });
  if (hasExamples) push({ ...d, fewShot: d.fewShot ? 0 : 2 });
  push({ ...d, answerLine: true, formatLock: false });
  push({ ...d, systemHoist: false });
  push({ ...d, trimFluff: false, labelEnum: false, jsonSkeleton: false });
  return out.slice(0, max);
}

export function describeOptions(o: RewriteOptions): string[] {
  const t: string[] = [];
  if (o.systemHoist) t.push('system_hoist');
  if (o.style === 'xml') t.push('xml_sections');
  if (o.style === 'markdown') t.push('markdown_sections');
  if (o.labelEnum) t.push('label_enum');
  if (o.jsonSkeleton) t.push('json_skeleton');
  if (o.formatLock) t.push('format_lock');
  if (o.fewShot) t.push(`few_shot×${o.fewShot}`);
  if (o.recency) t.push('instruction_recency');
  if (o.trimFluff) t.push('trim_fluff');
  if (o.answerLine) t.push('answer_line');
  return t;
}
