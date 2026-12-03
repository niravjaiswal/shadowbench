import type { PromptFeature, Suite } from '../../shared/types.ts';
import { VAR_RE } from '../util.ts';

/** Structured view of a prompt, recovered from free text by paragraph heuristics. */
export interface PromptDoc {
  role: string[]; // "You are ..." lines
  instructions: string[];
  format: string[]; // output-format instructions
  inputs: string[]; // paragraphs containing {{vars}}
  examples: string[]; // inline worked examples ("Review: ...\nSentiment: positive")
}

const FORMAT_RE =
  /\b(respond|reply|answer|output|return|format|json|lowercase|uppercase|one word|single word|label|no explanation|nothing else|only the)\b/i;
const ROLE_RE = /^\s*(you are|you're|act as|as an?)\b/i;

const stripMd = (s: string) =>
  s
    .replace(/^#{1,6}\s+.*$/gm, '') // headers
    .replace(/<\/?[a-z_][\w-]*>/gi, '') // xml-ish tags
    .trim();

/** A paragraph of >=2 "Key: value" lines without variables looks like a worked example. */
function isInlineExample(p: string): boolean {
  const lines = p.split('\n').filter((l) => l.trim());
  const kv = lines.filter((l) => /^\s*[A-Z][\w ]{0,24}:\s*\S/.test(l));
  return lines.length >= 2 && kv.length === lines.length && lines.length <= 6;
}

function countInlineExamples(text: string): number {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/^\s*([A-Z][\w ]{0,24}):[ \t]*(\S.*)$/gm)) {
    if (m[2].includes('{{')) continue;
    counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  let best = 0;
  for (const v of counts.values()) if (v >= 2) best = Math.max(best, v);
  return best;
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function parsePrompt(system: string, user: string): PromptDoc {
  const doc: PromptDoc = { role: [], instructions: [], format: [], inputs: [], examples: [] };
  const push = (p: string) => {
    const hasVar = new RegExp(VAR_RE.source).test(p);
    const clean = hasVar ? p.trim() : stripMd(p);
    if (!clean) return;
    if (hasVar) return void doc.inputs.push(clean);
    if (isInlineExample(clean)) return void doc.examples.push(clean);
    // split sentences: role / format / instruction
    const sentences = clean.split(/(?<=[.!?])\s+(?=[A-Z])/);
    const instr: string[] = [];
    for (const s of sentences) {
      if (ROLE_RE.test(s) && s.length < 300 && !doc.role.length && !instr.length) doc.role.push(s.trim());
      else if (FORMAT_RE.test(s) && /\b(respond|reply|output|return|answer|format)\b/i.test(s) && s.length < 300) doc.format.push(s.trim());
      else instr.push(s.trim());
    }
    if (instr.length) doc.instructions.push(instr.join(' '));
  };
  for (const p of paragraphs(system)) push(p);
  for (const p of paragraphs(user)) push(p);
  // de-dupe (canonical prompts often repeat instructions)
  doc.instructions = [...new Set(doc.instructions)];
  doc.format = [...new Set(doc.format)];
  return doc;
}

/** Detect prompt features from a rendered/template prompt. Returns graded values in [0,1]. */
export function detectFeatures(system: string, user: string, suite: Pick<Suite, 'taskType' | 'labels' | 'fields'>): Record<PromptFeature, number> {
  const all = `${system}\n\n${user}`;
  const lower = all.toLowerCase();
  const xml = /<(instructions|input|context|output_format|examples?|task|rules|document|text|ticket|invoice|review|report|labels|schema)\b[^>]*>/i.test(all) ? 1 : 0;
  const md = /^#{1,3}\s+\S/m.test(all) ? 1 : 0;
  const exampleCount = Math.max((all.match(/<example>|^\s*example\s*\d+\b/gim) ?? []).length, countInlineExamples(all));
  const fewShot = Math.min(1, exampleCount / 2);
  const contract =
    /\b(respond|reply|output|return|answer)\b[^.\n]{0,40}\bonly\b|\bonly (output|return|respond|reply)\b|\bno (explanation|prose|preamble|commentary|code fences?)\b|\bnothing else\b|\bdo not (include|add|write) (any )?(explanation|prose|other text|commentary)\b/i.test(
      all,
    )
      ? 1
      : 0;
  let labelEnum = 0;
  if (suite.taskType === 'classification' && suite.labels.length) {
    const present = suite.labels.filter((l) => lower.includes(l.toLowerCase())).length / suite.labels.length;
    const listed = suite.labels.filter((l) => new RegExp(`^\\s*[-*•]\\s*\`?${escapeRe(l)}\`?`, 'im').test(all)).length / suite.labels.length;
    labelEnum = Math.max(present * 0.6, listed);
  }
  let jsonSkel = 0;
  if (suite.taskType === 'extraction' && suite.fields.length) {
    const quoted = suite.fields.filter((f) => all.includes(`"${f}"`)).length / suite.fields.length;
    jsonSkel = /\{\s*\n?\s*"/.test(all) ? quoted : quoted * 0.5;
  }
  // instruction text after the last variable in the user message
  let recency = 0;
  const lastVar = [...user.matchAll(new RegExp(VAR_RE.source, 'g'))].pop();
  if (lastVar) {
    const tail = stripMd(user.slice((lastVar.index ?? 0) + lastVar[0].length)).replace(/<\/?[^>]+>/g, '').trim();
    recency = tail.length > 40 ? 1 : tail.length > 15 ? 0.5 : 0;
  }
  const sysClean = stripMd(system);
  const sysInstr = sysClean.length > 120 ? 1 : sysClean.length > 40 ? 0.5 : 0;
  const nonVarLen = all.replace(new RegExp(VAR_RE.source, 'g'), '').length;
  const brevity = nonVarLen < 500 ? 1 : nonVarLen < 1200 ? 0.6 : nonVarLen < 2200 ? 0.25 : 0;
  const answerLine = /answer:\s*</i.test(all) || /last line[^.\n]*answer:/i.test(all) ? 1 : 0;
  return {
    xml_tags: xml,
    markdown_headers: md,
    few_shot: fewShot,
    output_contract: contract,
    label_enum: labelEnum,
    json_skeleton: jsonSkel,
    instruction_recency: recency,
    system_instructions: sysInstr,
    brevity,
    answer_line: answerLine,
  };
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const FEATURE_LABELS: Record<PromptFeature, string> = {
  xml_tags: 'XML section tags',
  markdown_headers: 'Markdown headers',
  few_shot: 'Few-shot examples',
  output_contract: 'Explicit output contract',
  label_enum: 'Enumerated labels',
  json_skeleton: 'JSON skeleton',
  instruction_recency: 'Instruction after input',
  system_instructions: 'Instructions in system',
  brevity: 'Brevity',
  answer_line: '"Answer:" line',
};
