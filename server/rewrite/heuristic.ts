import type { Case, PromptChange, Suite } from '../../shared/types.ts';
import { parsePrompt, type PromptDoc } from './analyze.ts';
import type { RewriteOptions } from './profiles.ts';
import { VAR_RE, templateVars } from '../util.ts';

const FLUFF: RegExp[] = [
  /^you are a (very )?helpful( and (harmless|honest))?( ai)? assistant\.?\s*/i,
  /(?<=^you are an? )(very )?helpful,?\s+(and\s+\w+\s+)?/i,
  /\bplease\s+/gi,
  /\bkindly\s+/gi,
  /\s*thank you[.!]?\s*$/i,
  /\s*thanks[.!]?\s*$/i,
  /\b(make sure to|be sure to|remember to)\s+/gi,
  /!+/g,
];

function trim(s: string): string {
  let out = s;
  for (const re of FLUFF) out = out.replace(re, (m) => (m.startsWith('!') ? '.' : ''));
  out = out.replace(/\.\./g, '.').replace(/[ \t]{2,}/g, ' ').trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}

/** Strip any "{{var}}" decoration so the input paragraph can be re-wrapped. */
function inputBlocks(doc: PromptDoc): { name: string; text: string }[] {
  return doc.inputs.map((p) => {
    const vars = templateVars(p);
    const name = vars[0] ?? 'input';
    // Remove leading label lines like "Ticket:" or "### Ticket" and existing wrapping tags.
    const text = p
      .replace(/^#{1,6}\s+[^\n]*\n/, '')
      .replace(/^<[a-z_][\w-]*>\s*|\s*<\/[a-z_][\w-]*>$/gi, '')
      .replace(/^[A-Z][\w ]{0,30}:\s*(?=\{\{)/, '')
      .replace(/\n\s*[A-Z][\w ]{0,24}:\s*$/, '') // trailing completion cue like "Sentiment:"
      .trim();
    return { name, text };
  });
}

const tagName = (v: string) => v.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
const titleCase = (v: string) => v.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function outputContract(suite: Suite, o: RewriteOptions): string {
  if (o.answerLine && suite.taskType === 'classification')
    return 'You may reason briefly first. End with a final line of the form `Answer: <label>` using exactly one allowed label.';
  switch (suite.taskType) {
    case 'classification':
      return 'Output only the label — exactly one of the allowed labels, lowercase, with no punctuation, explanation or extra text.';
    case 'extraction':
      return 'Output only the JSON object. No code fences, no prose before or after it. Use null for any field that is not present.';
    default:
      return 'Output only the requested text. No preamble, no headings, no closing remarks.';
  }
}

function labelBlock(suite: Suite, style: RewriteOptions['style']): string {
  const list = suite.labels.map((l) => `- ${l}`).join('\n');
  if (style === 'xml') return `<labels>\n${list}\n</labels>`;
  if (style === 'markdown') return `## Allowed labels\n${list}`;
  return `Allowed labels:\n${list}`;
}

function skeleton(suite: Suite): string {
  const body = suite.fields.map((f) => `  "${f}": ...`).join(',\n');
  return `{\n${body}\n}`;
}

function skeletonBlock(suite: Suite, style: RewriteOptions['style']): string {
  const s = skeleton(suite);
  if (style === 'xml') return `<schema>\n${s}\n</schema>`;
  if (style === 'markdown') return `## JSON shape\n${s}`;
  return `JSON shape:\n${s}`;
}

function exampleBlock(suite: Suite, examples: Case[], style: RewriteOptions['style']): string {
  const fmt = (c: Case, i: number) => {
    const input = Object.values(c.vars).join('\n');
    const out = c.expected ?? '';
    if (style === 'xml') return `<example>\n<input>\n${input}\n</input>\n<output>${out}</output>\n</example>`;
    return `Example ${i + 1}\nInput: ${input}\nOutput: ${out}`;
  };
  const body = examples.map(fmt).join('\n\n');
  if (style === 'xml') return `<examples>\n${body}\n</examples>`;
  if (style === 'markdown') return `## Examples\n${body}`;
  return body;
}

function section(title: string, tag: string, body: string, style: RewriteOptions['style']): string {
  if (!body.trim()) return '';
  if (style === 'xml') return `<${tag}>\n${body.trim()}\n</${tag}>`;
  if (style === 'markdown') return `## ${title}\n${body.trim()}`;
  return body.trim();
}

/** The core instruction sentence used for recency restatement. */
const IMPERATIVE = /^(please\s+)?(classify|extract|summari[sz]e|read|decide|identify|determine|write|translate|label|categori[sz]e|route|pick|choose|generate|rewrite|tag|detect|rate|score|answer)\b/i;

function coreInstruction(doc: PromptDoc): string {
  const sentences = doc.instructions.flatMap((p) => p.split(/(?<=[.!?])\s+/));
  const pick = sentences.find((x) => IMPERATIVE.test(x.trim())) ?? sentences[0] ?? doc.role[0] ?? '';
  return trim(pick.replace(/^you are[^.]*\.\s*/i, '')).trim();
}

/** Once instructions move away from the input, positional words ("above") no longer hold. */
const dePosition = (s: string) => s.replace(/\s+(above|below)(?=[\s.,;])/gi, '');

export interface RewriteOutput {
  systemPrompt: string;
  userTemplate: string;
  changes: PromptChange[];
}

export function heuristicRewrite(suite: Suite, examples: Case[], o: RewriteOptions): RewriteOutput {
  const doc = parsePrompt(suite.systemPrompt, suite.userTemplate);
  const changes: PromptChange[] = [];
  const clean = (s: string) => (o.trimFluff ? trim(s) : s);

  const role = doc.role.map(clean).filter(Boolean);
  const instructions = doc.instructions.map(clean).map((x) => (o.systemHoist ? dePosition(x) : x)).filter(Boolean);
  // drop the canonical format lines when we restate a stronger contract
  // When we restate a stronger contract, drop canonical format lines it subsumes (keep ones with specifics).
  const generic = (f: string) => /only|nothing else|no explanation/i.test(f) || (f.length < 90 && !/[:\d"`]|YYYY|ISO/i.test(f));
  const format = o.formatLock || o.answerLine ? doc.format.map(clean).filter((f) => !generic(f)) : doc.format.map(clean);
  if (o.trimFluff && JSON.stringify([...doc.role, ...doc.instructions]) !== JSON.stringify([...role, ...instructions]))
    changes.push({ transform: 'trim_fluff', description: 'Removed pleasantries and filler phrases that add tokens without constraining behavior.' });

  const instrParts: string[] = [];
  if (role.length) instrParts.push(o.style === 'xml' ? role.join('\n') : role.join(' '));
  const rulesBody = instructions.join('\n\n');
  const blocks: string[] = [];
  if (role.length) blocks.push(role.join(' '));
  blocks.push(section('Instructions', 'instructions', rulesBody, o.style));
  if (suite.taskType === 'classification' && o.labelEnum && suite.labels.length) {
    blocks.push(labelBlock(suite, o.style));
    changes.push({ transform: 'label_enum', description: `Listed all ${suite.labels.length} allowed labels explicitly.` });
  }
  if (suite.taskType === 'extraction' && o.jsonSkeleton && suite.fields.length) {
    blocks.push(skeletonBlock(suite, o.style));
    changes.push({ transform: 'json_skeleton', description: `Added a literal JSON skeleton with the ${suite.fields.length} required keys.` });
  }
  const contract = o.formatLock || o.answerLine ? outputContract(suite, o) : '';
  const formatBody = [...format, contract].filter(Boolean).join('\n');
  blocks.push(section('Output format', 'output_format', formatBody, o.style));
  if (o.formatLock) changes.push({ transform: 'format_lock', description: 'Replaced the soft format request with an explicit output contract.' });
  if (o.answerLine) changes.push({ transform: 'answer_line', description: 'Allow brief reasoning, then a parseable `Answer:` final line (costs output tokens).' });

  const usable = examples.filter((e) => e.expected).slice(0, o.fewShot);
  if (usable.length) {
    blocks.push(exampleBlock(suite, usable, o.style));
    changes.push({ transform: 'few_shot', description: `Added ${usable.length} worked example${usable.length > 1 ? 's' : ''} from cases flagged as examples (excluded from scoring).` });
  } else if (doc.examples.length) {
    const body = doc.examples.join('\n\n');
    blocks.push(o.style === 'xml' ? `<examples>\n${body}\n</examples>` : o.style === 'markdown' ? `## Examples\n${body}` : body);
  }
  if (o.style === 'xml') changes.push({ transform: 'xml_sections', description: 'Wrapped instructions, labels/schema, output format and input in XML tags.' });
  if (o.style === 'markdown') changes.push({ transform: 'markdown_sections', description: 'Organized the prompt into Markdown sections.' });

  const instructionText = blocks.filter(Boolean).join('\n\n');

  // user message: the inputs, wrapped per style
  const inputs = inputBlocks(doc);
  const inputText = inputs
    .map(({ name, text }) => {
      if (o.style === 'xml') return `<${tagName(name)}>\n${text}\n</${tagName(name)}>`;
      if (o.style === 'markdown') return `## ${titleCase(name)}\n${text}`;
      return `${titleCase(name)}:\n${text}`;
    })
    .join('\n\n');

  let systemPrompt: string;
  let userTemplate: string;
  if (o.systemHoist) {
    systemPrompt = instructionText;
    userTemplate = inputText;
    changes.unshift({ transform: 'system_hoist', description: 'Moved role, rules and output format into the system prompt; the user turn carries only the input.' });
  } else {
    systemPrompt = role.join(' ');
    userTemplate = [blocks.slice(role.length ? 1 : 0).filter(Boolean).join('\n\n'), inputText].filter(Boolean).join('\n\n');
  }

  if (o.recency) {
    const core = coreInstruction(doc);
    const tail = [core, contract || format[0] || ''].filter(Boolean).join(' ');
    if (tail) {
      userTemplate += o.style === 'xml' ? `\n\n<reminder>${tail}</reminder>` : `\n\n${tail}`;
      changes.push({ transform: 'instruction_recency', description: 'Restated the core instruction and output contract after the input.' });
    }
  }

  // Safety: every variable from the canonical prompt must survive.
  const want = templateVars(suite.systemPrompt + '\n' + suite.userTemplate);
  const have = new Set(templateVars(systemPrompt + '\n' + userTemplate));
  const missing = want.filter((v) => !have.has(v));
  if (missing.length) userTemplate += '\n\n' + missing.map((v) => `{{${v}}}`).join('\n');

  return { systemPrompt: systemPrompt.trim(), userTemplate: userTemplate.trim(), changes };
}

export function validateTemplate(canonSystem: string, canonUser: string, system: string, user: string) {
  const want = new Set(templateVars(canonSystem + '\n' + canonUser));
  const have = new Set(templateVars(system + '\n' + user));
  const missing = [...want].filter((v) => !have.has(v));
  const extra = [...have].filter((v) => !want.has(v));
  return { ok: missing.length === 0 && extra.length === 0, missing, extra };
}

export { VAR_RE };
