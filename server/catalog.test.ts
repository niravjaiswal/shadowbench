import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { useTempDb } from './test-helpers.ts';

// Isolated database and a fake router; both must be set before the modules load.
const dbPath = useTempDb('catalog');
process.env.GATEWAY_BASE_URL = 'http://router.test/v1';
process.env.GATEWAY_API_KEY = 'test-key';
process.env.GATEWAY_HEADERS = '{"x-team":"evals"}';
const { importModels, inferFamily, lookupReference, modelKey } = await import('./catalog.ts');
const { Models } = await import('./db.ts');

after(() => {
  for (const s of ['', '-wal', '-shm']) rmSync(dbPath + s, { force: true });
});

test('modelKey: one name per model across router spellings', () => {
  const same = ['gpt-6.2-sol', 'openai/gpt-6.2-sol', 'GPT-6.2-Sol', 'gpt-6.2-sol-2026-11-01', 'gpt-6.2-sol:free'];
  assert.deepEqual(new Set(same.map(modelKey)), new Set(['gpt-6-2-sol']));
  assert.equal(modelKey('anthropic/claude-sonnet-5.5'), modelKey('claude-sonnet-5-5'));
  assert.equal(modelKey('anthropic.claude-haiku-5-5'), 'claude-haiku-5-5');
  assert.equal(modelKey('llama3.2:latest'), 'llama3-2');
});

test('lookupReference: exact, prefixed-by-vendor and versioned-suffix matches', () => {
  assert.equal(lookupReference('openai/gpt-6.2-sol')?.input, 2);
  assert.equal(lookupReference('anthropic/claude-sonnet-5.5')?.label, 'Claude Sonnet 5.5');
  assert.equal(lookupReference('mistralai/mistral-large-4-0')?.label, 'Mistral Large 4');
  assert.equal(lookupReference('totally-unknown-model'), null);
  assert.equal(lookupReference('gpt-6'), null, 'a shorter name must not match a longer key');
});

test('inferFamily: from vendor prefix or model name', () => {
  assert.equal(inferFamily('anthropic/claude-x'), 'anthropic');
  assert.equal(inferFamily('claude-sonnet-5-5'), 'anthropic');
  assert.equal(inferFamily('gpt-6-luna'), 'openai');
  assert.equal(inferFamily('meta-llama/llama-4-scout'), 'meta');
  assert.equal(inferFamily('mixtral-8x7b'), 'mistral');
  assert.equal(inferFamily('x-ai/grok-5'), 'xai');
  assert.equal(inferFamily('acme/whatever'), 'generic');
});

test('importModels: pulls any router listing, prices it, adds models disabled', async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
    return new Response(
      JSON.stringify({
        data: [
          { id: 'vendor/priced', name: 'Priced Model', pricing: { prompt: '0.000003', completion: '0.000015' } },
          { id: 'openai/gpt-6.2-sol' },
          { id: 'acme/mystery' },
          { id: 'text-embedding-9' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  try {
    const r = await importModels('gateway');
    assert.deepEqual(r, { provider: 'gateway', total: 3, added: 3, updated: 0, pricedByEndpoint: 1, pricedByReference: 1, unpriced: 1 });
    assert.equal(calls[0].url, 'http://router.test/v1/models');
    assert.equal(calls[0].headers.Authorization, 'Bearer test-key');
    assert.equal(calls[0].headers['x-team'], 'evals');

    const priced = Models.get('gateway:vendor/priced')!;
    assert.deepEqual([priced.inputPrice, priced.outputPrice, priced.enabled, priced.label], [3, 15, false, 'Priced Model']);
    const ref = Models.get('gateway:openai/gpt-6.2-sol')!;
    assert.deepEqual([ref.inputPrice, ref.family, ref.label], [2, 'openai', 'GPT-6.2 Sol']);
    assert.match(Models.get('gateway:acme/mystery')!.notes!, /Price unknown/);

    // A hand-entered price survives re-import when the router publishes none…
    Models.upsert({ ...Models.get('gateway:acme/mystery')!, inputPrice: 9, outputPrice: 9 });
    const again = await importModels('gateway');
    assert.equal(again.added, 0);
    assert.equal(again.updated, 1, 'only the endpoint-priced model is refreshed');
    assert.equal(Models.get('gateway:acme/mystery')!.inputPrice, 9);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('importModels: unconfigured provider is refused before any network call', async () => {
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(importModels('openai'), /not configured/);
});
