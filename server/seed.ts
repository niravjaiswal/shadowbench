import type { Case, Suite } from '../shared/types.ts';
import { Cases, Models, Suites } from './db.ts';
import { seedModels } from './catalog.ts';
import { generateShadow } from './rewrite/service.ts';
import { rng } from './util.ts';

type CaseSeed = Omit<Case, 'id' | 'suiteId' | 'idx'>;
const c = (vars: Record<string, string>, expected: string, tags: string[] = [], isExample = false): CaseSeed => ({ vars, expected, tags, isExample });

// ------------------------------------------------------------------ 1. ticket triage
const TICKETS: [string, string, string[]?][] = [
  ['I was charged twice for my Pro plan this month. Can you refund the duplicate charge?', 'billing'],
  ["Why did my invoice go up from $49 to $79? I didn't change anything on our account.", 'billing'],
  ["Need a VAT invoice with our company tax ID for last quarter's payments.", 'billing'],
  ['My card expired and now payment is failing — how do I update it before you suspend us?', 'billing'],
  ['We were billed for 12 seats but we only have 9 active users on the team.', 'billing'],
  ["The deploy button spins forever and then shows 'Error 500' every time I push from the dashboard.", 'bug'],
  ['Custom domain SSL cert shows as expired in Chrome even though your panel says it renewed yesterday.', 'bug'],
  ["Environment variables I set in the UI aren't picked up by my build — they work fine via the CLI.", 'bug'],
  ["The log viewer cuts off after 1000 lines and the 'load more' button does nothing.", 'bug'],
  ['CSV export of usage data has all the dates shifted by one day.', 'bug'],
  ['Would love to see ARM instances offered, our workloads would be way cheaper on them.', 'feature_request'],
  ['Any plans to support deploy previews for GitLab merge requests like you do for GitHub PRs?', 'feature_request'],
  ['Please add an audit log so we can see who changed DNS records and when.', 'feature_request'],
  ['Can you add dark mode to the dashboard? My eyes are burning at 2am.', 'feature_request'],
  ["It'd be great if we could set spending alerts per project instead of per account.", 'feature_request'],
  ["I lost my phone and can't get past 2FA. How can I get back into my account?", 'account_access'],
  ['Password reset email never arrives, I already checked spam and promotions.', 'account_access'],
  ['Our admin left the company and nobody else has owner rights on the team. How do we regain control?', 'account_access'],
  ['SSO login with Okta redirects me back to the login page in an endless loop.', 'account_access'],
  ["I'm locked out after too many attempts. It says try again in 24 hours but I need access now.", 'account_access'],
  ['Please cancel my subscription at the end of this billing cycle.', 'cancellation'],
  ["We're moving to another provider. How do I close the account and have all our data deleted?", 'cancellation', ['hard']],
  ['I want to downgrade to the free tier and stop being charged going forward.', 'cancellation', ['hard']],
  ["Cancel the add-on database plan, we don't use it anymore.", 'cancellation'],
  ['All our sites in eu-west are returning 502 since 14:05 UTC. Is there an incident?', 'outage'],
  ['API is timing out for every request right now and the status page says all green??', 'outage'],
  ['Our databases are unreachable, production is down, please help ASAP.', 'outage'],
  ['DNS resolution for our domains stopped working about 20 minutes ago.', 'outage'],
  ['How do I set up a cron job that runs every 15 minutes?', 'how_to'],
  ["What's the right way to roll back to a previous deployment?", 'how_to'],
  ['How can I connect my app to a managed Postgres database that lives in a different region?', 'how_to'],
  ['Is there a way to invite a contractor with read-only access to one project?', 'how_to'],
  ['How do I configure a redirect from www to the apex domain?', 'how_to'],
  ["Do you have an office in Berlin? I'd like to drop by to chat about a partnership.", 'other'],
  ['Just wanted to say your support team was amazing last week, thank you!', 'other'],
  ['Are you hiring developer advocates right now?', 'other'],
  ['Got charged after I cancelled last month — please refund it and make sure the account is really closed.', 'billing', ['hard']],
  ["Since yesterday's platform update my builds fail with 'out of memory' — is this a bug or do I need a bigger plan?", 'bug', ['hard']],
  ['Login works but the dashboard renders a blank white page on every route.', 'bug', ['hard']],
  ['How do I export all of my data before I cancel?', 'how_to', ['hard']],
  ['Status page shows degraded performance for our region, our latency doubled in the last hour.', 'outage', ['hard']],
  ['Can someone from your team fill out our vendor security questionnaire?', 'other', ['hard']],
];
const TICKET_EXAMPLES: [string, string][] = [
  ['My invoice shows a charge for a plan I never signed up for.', 'billing'],
  ['Can I get a webhook when a deploy finishes?', 'feature_request'],
  ["The 'Add domain' form throws a JavaScript error and won't submit.", 'bug'],
];

// ------------------------------------------------------------------ 2. invoice extraction
const VENDORS = ['Northwind Traders', 'Globex Logistics GmbH', 'Initech Software Ltd', 'Umbrella Office Supply', 'Stark Industrial Parts', 'Wayne Facility Services', 'Hooli Cloud Inc.', 'Soylent Catering Co.', 'Vandelay Imports', 'Pied Piper Data LLC', 'Acme Fasteners', 'Tyrell Biotech AG'];
const CURRENCIES: [string, string][] = [
  ['USD', '$'],
  ['EUR', '€'],
  ['GBP', '£'],
  ['CAD', 'CA$'],
];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function invoices(n: number, seed: number): CaseSeed[] {
  const r = rng(seed);
  const out: CaseSeed[] = [];
  for (let i = 0; i < n; i++) {
    const vendor = VENDORS[i % VENDORS.length];
    const [cur, sym] = CURRENCIES[Math.floor(r() * CURRENCIES.length)];
    const y = 2026;
    const mo = 1 + Math.floor(r() * 11);
    const d = 1 + Math.floor(r() * 27);
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const num = `${['INV', 'NW', 'GX', 'A'][i % 4]}-${String(1000 + Math.floor(r() * 9000))}${i % 3 === 0 ? '-B' : ''}`;
    const lines = 1 + Math.floor(r() * 3);
    const items: [string, number][] = [];
    for (let k = 0; k < lines; k++) items.push([['Consulting hours', 'Annual license', 'Shipping & handling', 'Support retainer', 'Hardware kit', 'Onsite visit'][Math.floor(r() * 6)], Math.round(r() * 180000) / 100 + 20]);
    const subtotal = items.reduce((s, [, v]) => s + v, 0);
    const tax = Math.round(subtotal * (cur === 'USD' ? 0.07 : 0.2) * 100) / 100;
    const total = Math.round((subtotal + tax) * 100) / 100;
    const money = (v: number) => `${sym}${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const human = `${MONTHS[mo - 1]} ${d}, ${y}`;
    const style = i % 3;
    let text: string;
    if (style === 0)
      text = `${vendor.toUpperCase()}\nINVOICE ${num}\nDate: ${human}\n\n${items.map(([n2, v]) => `${n2.padEnd(22)} ${money(v)}`).join('\n')}\nSubtotal ${money(subtotal)}\nTax ${money(tax)}\nTOTAL DUE ${money(total)} ${cur}`;
    else if (style === 1)
      text = `From: billing@${vendor.toLowerCase().replace(/[^a-z]/g, '')}.example\nSubject: Your invoice #${num}\n\nHi there,\nPlease find your invoice dated ${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}/${y} (dd/mm/yyyy) attached. Amount payable: ${money(total)} (${cur}), incl. tax of ${money(tax)}.\n\nThanks,\n${vendor} Accounts`;
    else
      text = `| Field | Value |\n|---|---|\n| Supplier | ${vendor} |\n| Ref | ${num} |\n| Issued | ${iso} |\n| Net | ${money(subtotal)} |\n| VAT/Tax | ${money(tax)} |\n| Gross total | ${money(total)} |\n| Currency | ${cur} |`;
    out.push({
      vars: { invoice: text },
      expected: JSON.stringify({ vendor, invoice_number: num, invoice_date: iso, total_amount: total, currency: cur }),
      tags: [`style-${style}`],
      isExample: false,
    });
  }
  return out;
}

// ------------------------------------------------------------------ 3. incident summaries
const INCIDENTS: [string, string][] = [
  [
    'At 09:12 UTC the checkout service began returning errors. Investigation found that a configuration change deployed at 09:05 set the payment gateway timeout to 50ms instead of 5000ms. Roughly 18% of checkout attempts failed over 41 minutes. The change was reverted at 09:53 and error rates returned to normal.',
    'A misconfigured payment gateway timeout deployed at 09:05 caused 18% of checkouts to fail for 41 minutes until the change was reverted.',
  ],
  [
    'Users in Asia-Pacific reported slow page loads starting around 02:30 UTC. A CDN provider had a partial outage in its Singapore point of presence, routing traffic to Tokyo. Median latency for APAC users increased from 180ms to 1.4s. Service recovered when the provider restored the Singapore PoP at 04:10 UTC.',
    'A CDN outage in Singapore increased APAC page latency from 180ms to 1.4s for about 100 minutes until the provider restored the location.',
  ],
  [
    'The nightly billing job failed to run on March 3. A database migration had renamed the invoices.status column, and the job query was not updated. About 4,200 customers were not invoiced on schedule. Engineers patched the query and re-ran the job the next morning.',
    'A renamed database column broke the nightly billing job, leaving 4,200 customers uninvoiced until the query was patched and re-run.',
  ],
  [
    'Starting at 16:40, login requests began failing for customers using SAML single sign-on. The identity provider certificate had expired and automatic rotation was disabled during a security review. All SSO customers were unable to log in for 2 hours. Support rotated the certificate manually at 18:41.',
    'An expired identity provider certificate blocked all SAML SSO logins for two hours until support rotated it manually.',
  ],
  [
    'A memory leak in version 3.8.1 of the image resizing worker caused pods to be OOM-killed every few minutes. Thumbnail generation backed up and new uploads showed broken images for about 3 hours. Rolling back to 3.8.0 cleared the backlog.',
    'A memory leak in image worker 3.8.1 crashed pods and left new uploads with broken thumbnails for three hours until a rollback.',
  ],
  [
    'Search results became stale on Tuesday afternoon. The indexing pipeline consumer had stalled after a Kafka broker restart and did not reconnect. New products did not appear in search for 6 hours. Restarting the consumer and adding a reconnect health check resolved the issue.',
    'A stalled indexing consumer after a Kafka broker restart kept new products out of search for six hours until it was restarted.',
  ],
  [
    'Email notifications were delayed by up to 90 minutes. The email provider rate-limited our account after a marketing campaign sent 2 million messages from the transactional pool. Password reset and receipt emails were affected. Traffic was split into separate pools to prevent recurrence.',
    'A marketing campaign sent from the transactional email pool triggered rate limits, delaying password reset and receipt emails by up to 90 minutes.',
  ],
  [
    'At 11:00 a deployment of the mobile API removed a deprecated field that older app versions still required. Users on app versions below 5.2 saw crashes on launch, about 9% of the active base. The field was restored in a hotfix at 12:15.',
    'Removing a deprecated API field crashed older mobile app versions for about 9% of users until a hotfix restored it 75 minutes later.',
  ],
  [
    'Disk usage on the primary Postgres node reached 100% because WAL archiving to object storage had silently failed for two days. Writes were rejected for 25 minutes. Engineers freed space, fixed the archive credentials and failed over to a replica with more storage.',
    'Silently failing WAL archiving filled the primary database disk and rejected writes for 25 minutes until space was freed and credentials fixed.',
  ],
  [
    'Customers on the EU cluster saw duplicate charges after a retry storm. A network partition between the API and the payment processor caused timeouts, and the client retried without idempotency keys. About 300 customers were double charged and later refunded automatically.',
    'A network partition triggered payment retries without idempotency keys, double charging about 300 EU customers who were later refunded.',
  ],
  [
    'The analytics dashboard showed zero traffic for all sites between 03:00 and 05:30 UTC. A daylight-saving time bug in the aggregation job skipped the hour boundary and dropped buckets. Raw events were intact and the aggregates were backfilled.',
    'A daylight-saving bug in the aggregation job dropped dashboard traffic data for 2.5 hours; raw events were intact and the data was backfilled.',
  ],
  [
    'A routine certificate renewal for api.example.com failed because DNS validation records were deleted in a cleanup script. The certificate expired on Saturday and API clients failed TLS handshakes for 70 minutes. On-call restored the records and reissued the certificate.',
    'A cleanup script deleted DNS validation records, so the API certificate expired and clients failed TLS handshakes for 70 minutes.',
  ],
];

// ------------------------------------------------------------------ 4. review sentiment
const REVIEWS: [string, string][] = [
  ['Absolutely love these headphones, the noise cancelling is magic on flights.', 'positive'],
  ['Stopped charging after two weeks. Total waste of money.', 'negative'],
  ['It is a blender. It blends. Nothing more to say.', 'neutral'],
  ['Great sound quality but the ear cushions started peeling within a month.', 'mixed'],
  ['Setup took five minutes and it has worked flawlessly since.', 'positive'],
  ['The app crashes every time I try to sync, and support keeps closing my ticket.', 'negative'],
  ['Delivered on Tuesday as promised. Box contained the charger and the manual.', 'neutral'],
  ['Comfortable to wear all day, though the battery barely lasts until dinner.', 'mixed'],
  ['Best purchase I have made this year, my back pain is gone.', 'positive'],
  ['Smells like burning plastic when you turn it on. Returned it.', 'negative'],
  ['The color is slightly darker than the photos but otherwise as described.', 'neutral'],
  ['Fast and quiet, but the companion app is a privacy nightmare.', 'mixed'],
  ['My kids are obsessed with it and it survived being dropped down the stairs.', 'positive'],
  ['Cheap materials, wobbly legs and two screws were missing.', 'negative'],
  ['I use it mostly for podcasts. It turns on and plays audio.', 'neutral'],
  ['Picture quality is stunning; the remote feels like a toy though.', 'mixed'],
  ['Customer service replaced my unit within two days, no questions asked. Impressed.', 'positive'],
  ['Arrived scratched and the replacement was scratched too.', 'negative'],
  ['Weighs about 2kg and fits in a standard backpack.', 'neutral'],
  ['Does the job well enough, but for this price I expected a metal body.', 'mixed'],
  ['Crisp keys, beautiful backlight, I type faster on it already.', 'positive'],
  ['Worse than my ten-year-old model in every way.', 'negative'],
  ['Comes with a USB-C cable but no wall adapter.', 'neutral'],
  ['Love the design, hate the subscription you need to unlock half the features.', 'mixed'],
  ['Exceeded expectations — sturdy, quiet, and easy to clean.', 'positive'],
  ['Instructions were in a language I do not speak and it never paired with my phone.', 'negative'],
  ['Ordered the medium; it fits like a medium.', 'neutral'],
  ['The coffee tastes great but the machine is loud enough to wake the whole house.', 'mixed'],
  ['Not bad at all, honestly better than I expected for the price.', 'positive'],
  ['I guess it works, but I would not buy it again.', 'negative'],
  ['Shipping took a while. The product itself is fine.', 'neutral'],
  ['Brilliant camera in daylight, muddy and noisy at night.', 'mixed'],
];
const REVIEW_EXAMPLES: [string, string][] = [
  ['Works perfectly and looks great on my desk.', 'positive'],
  ['Broke on day one and the seller ignored me.', 'negative'],
  ['Lightweight and decent, but the lid does not seal properly.', 'mixed'],
];

export interface SuiteSeed {
  suite: Omit<Suite, 'id' | 'createdAt' | 'updatedAt'> & { id: string };
  cases: CaseSeed[];
}

export const SUITES: SuiteSeed[] = [
  {
    suite: {
      id: 'su_ticket_triage',
      name: 'Support ticket triage',
      description: 'Route inbound SaaS support tickets to one of 8 queues. Canonical prompt was hand-tuned on GPT-6.2 Sol (markdown, soft output format).',
      taskType: 'classification',
      labels: ['billing', 'bug', 'feature_request', 'account_access', 'cancellation', 'outage', 'how_to', 'other'],
      fields: [],
      systemPrompt: `# Role
You are a helpful customer support assistant for Acme Cloud, a hosting platform.

# Task
Please read the customer ticket and decide which team should handle it. The possible categories are billing, bug, feature_request, account_access, cancellation, outage, how_to and other. Pick the single best category, even if the ticket mentions several topics.

# Format
Reply with the category name.`,
      userTemplate: `Ticket:
{{ticket}}`,
      referenceModelId: 'sim:gpt-6.2-sol',
      passThreshold: 0.45,
    },
    cases: [...TICKET_EXAMPLES.map(([t, l]) => c({ ticket: t }, l, ['example'], true)), ...TICKETS.map(([t, l, tags]) => c({ ticket: t }, l, tags ?? []))],
  },
  {
    suite: {
      id: 'su_invoice_extract',
      name: 'Invoice field extraction',
      description: 'Pull vendor, number, ISO date, total and currency from messy invoices (3 layouts). Canonical prompt was tuned on Claude Sonnet 5.5 (XML tags).',
      taskType: 'extraction',
      labels: [],
      fields: ['vendor', 'invoice_number', 'invoice_date', 'total_amount', 'currency'],
      systemPrompt: 'You extract structured data from invoices for an accounts-payable system.',
      userTemplate: `<instructions>
Extract these fields from the invoice: vendor, invoice_number, invoice_date (as YYYY-MM-DD), total_amount (the final amount due, as a number) and currency (ISO 4217 code).
Return them as a JSON object.
</instructions>

<invoice>
{{invoice}}
</invoice>`,
      referenceModelId: 'sim:claude-sonnet-5-5',
      passThreshold: 0.45,
    },
    cases: [...invoices(2, 99).map((x) => ({ ...x, isExample: true, tags: ['example'] })), ...invoices(30, 7)],
  },
  {
    suite: {
      id: 'su_incident_summary',
      name: 'Incident one-liners',
      description: 'Summarize post-incident reports into a single sentence for a status digest. Scored by ROUGE-L vs a reference summary. Canonical prompt was tuned on Gemini 4 Hydrogen (input first, instruction last).',
      taskType: 'freeform',
      labels: [],
      fields: [],
      systemPrompt: '',
      userTemplate: `Incident report:
{{report}}

Summarize the incident above in one sentence of at most 30 words, covering what broke, why, and the impact on customers.`,
      referenceModelId: 'sim:gemini-4-hydrogen',
      passThreshold: 0.45,
    },
    cases: INCIDENTS.map(([r, s]) => c({ report: r }, s)),
  },
  {
    suite: {
      id: 'su_review_sentiment',
      name: 'Review sentiment (Llama-tuned)',
      description: 'Four-way sentiment on product reviews. Canonical prompt was tuned on a self-hosted Llama 4 Scout: terse, plain text, inline examples.',
      taskType: 'classification',
      labels: ['positive', 'negative', 'neutral', 'mixed'],
      fields: [],
      systemPrompt: '',
      userTemplate: `Classify the sentiment of the review as positive, negative, neutral, or mixed. Answer with one word only.

Review: The battery lasts forever and the screen is gorgeous.
Sentiment: positive

Review: Arrived broken and support never answered.
Sentiment: negative

Review: {{review}}
Sentiment:`,
      referenceModelId: 'sim:llama-4-scout',
      passThreshold: 0.45,
    },
    cases: [...REVIEW_EXAMPLES.map(([t, l]) => c({ review: t }, l, ['example'], true)), ...REVIEWS.map(([t, l]) => c({ review: t }, l))],
  },
];

export async function seedAll(opts: { force?: boolean } = {}) {
  seedModels();
  const created: string[] = [];
  for (const s of SUITES) {
    if (Suites.get(s.suite.id) && !opts.force) continue;
    if (Suites.get(s.suite.id)) Suites.remove(s.suite.id);
    Suites.create(s.suite);
    Cases.replaceAll(s.suite.id, s.cases);
    created.push(s.suite.id);
    const suite = Suites.get(s.suite.id)!;
    for (const m of Models.list().filter((x) => x.provider === 'simulated')) {
      await generateShadow(suite, m, m.id === suite.referenceModelId ? 'identity' : 'heuristic');
    }
  }
  return created;
}
