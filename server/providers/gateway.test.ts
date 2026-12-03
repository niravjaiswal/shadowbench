import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gatewayConfig, joinUrl, parseHeaders, parseModelList } from './gateway.ts';

test('gatewayConfig: unset → not configured, generic name', () => {
  const g = gatewayConfig({});
  assert.equal(g.baseURL, '');
  assert.equal(g.name, 'Gateway');
  assert.equal(g.apiKey, undefined);
  assert.deepEqual(g.headers, {});
});

test('gatewayConfig: reads URL, key, display name and headers', () => {
  const g = gatewayConfig({ GATEWAY_BASE_URL: ' http://localhost:4000 ', GATEWAY_API_KEY: 'sk-test', GATEWAY_NAME: 'LiteLLM', GATEWAY_HEADERS: '{"x-team":"evals","x-n":3}' });
  assert.equal(g.baseURL, 'http://localhost:4000');
  assert.equal(g.apiKey, 'sk-test');
  assert.equal(g.name, 'LiteLLM');
  assert.deepEqual(g.headers, { 'x-team': 'evals', 'x-n': '3' });
  assert.equal(g.headerError, null);
});

test('gatewayConfig: legacy CUSTOM_OPENAI_* names still work, new names win', () => {
  assert.equal(gatewayConfig({ CUSTOM_OPENAI_BASE_URL: 'http://old/v1' }).baseURL, 'http://old/v1');
  assert.equal(gatewayConfig({ CUSTOM_OPENAI_BASE_URL: 'http://old/v1', GATEWAY_BASE_URL: 'http://new/v1' }).baseURL, 'http://new/v1');
});

test('parseHeaders: rejects non-objects, bad JSON and nested values without throwing', () => {
  assert.deepEqual(parseHeaders(undefined), { headers: {}, error: null });
  assert.match(parseHeaders('{nope').error!, /not valid JSON/);
  assert.match(parseHeaders('["a"]').error!, /JSON object/);
  assert.match(parseHeaders('{"a":{"b":1}}').error!, /must be a string/);
});

test('joinUrl: one slash between base and path', () => {
  assert.equal(joinUrl('https://x/v1', 'models'), 'https://x/v1/models');
  assert.equal(joinUrl('https://x/v1/', '/models'), 'https://x/v1/models');
  assert.equal(joinUrl('https://generativelanguage.googleapis.com/v1beta/openai/', 'models'), 'https://generativelanguage.googleapis.com/v1beta/openai/models');
});

test('parseModelList: plain OpenAI-style listing (no pricing)', () => {
  const out = parseModelList({ object: 'list', data: [{ id: 'gpt-6.2-sol', object: 'model' }, { id: 'text-embedding-4' }, { id: 'whisper-2' }] });
  assert.deepEqual(out, [{ id: 'gpt-6.2-sol', name: undefined, contextWindow: undefined, inputPrice: undefined, outputPrice: undefined }]);
});

test('parseModelList: per-token pricing in either naming convention becomes $/1M', () => {
  const out = parseModelList({
    data: [
      { id: 'vendor/a', name: 'Vendor: Model A', context_length: 200000, pricing: { prompt: '0.000002', completion: '0.00001' } },
      { id: 'b', pricing: { input: 0.0000001, output: 0.0000005 }, context_window: 128000 },
    ],
  });
  assert.deepEqual(out[0], { id: 'vendor/a', name: 'Model A', contextWindow: 200000, inputPrice: 2, outputPrice: 10 });
  assert.deepEqual(out[1], { id: 'b', name: undefined, contextWindow: 128000, inputPrice: 0.1, outputPrice: 0.5 });
});

test('parseModelList: skips variants, non-text models, duplicates and junk', () => {
  const out = parseModelList({
    data: [
      { id: 'm' },
      { id: 'm' },
      { id: 'm:free' },
      { id: 'img', architecture: { output_modalities: ['image'] } },
      { id: 'emb', type: 'embedding' },
      { id: '' },
      null,
      { id: 'n', pricing: { prompt: '-1' } },
    ],
  });
  assert.deepEqual(
    out.map((m) => [m.id, m.inputPrice]),
    [
      ['m', undefined],
      ['n', undefined],
    ],
  );
});

test('parseModelList: tolerates a bare array and garbage bodies', () => {
  assert.equal(parseModelList([{ id: 'x' }]).length, 1);
  assert.deepEqual(parseModelList({ error: 'nope' }), []);
  assert.deepEqual(parseModelList(null), []);
});
