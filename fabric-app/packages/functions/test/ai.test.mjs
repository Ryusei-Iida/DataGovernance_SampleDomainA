import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { askModel, recognizeSpeech } from '../dist/ai.js';

test('model tool proposal is bounded and does not perform a database write', async (t) => {
  t.after(() => mock.restoreAll());
  const fetchMock = mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.store, false);
    assert.equal(request.tools[0].name, 'propose_request');
    return new Response(JSON.stringify({
      status: 'completed',
      output: [{ type: 'function_call', name: 'propose_request', arguments: '{"title":"  Poster  ","notes":"Store"}' }],
    }));
  });
  const result = await askModel('Create a poster request', 'test-credential');
  assert.equal(result.ok, true);
  assert.equal(result.action, 'create-request');
  assert.equal(result.title, 'Poster');
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('unsupported tools and invalid years are rejected', async (t) => {
  t.after(() => mock.restoreAll());
  for (const call of [
    { name: 'delete_everything', arguments: '{}' },
    { name: 'show_sales', arguments: '{"year":2030}' },
    { name: 'propose_request', arguments: '{"title":"","notes":""}' },
  ]) {
    mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
      status: 'completed', output: [{ type: 'function_call', ...call }],
    })));
    assert.equal((await askModel('request', 'test-credential')).ok, false);
    mock.restoreAll();
  }
});

test('provider authentication and incomplete generation surface failures', async (t) => {
  t.after(() => mock.restoreAll());
  mock.method(globalThis, 'fetch', async () => new Response('private provider response', { status: 401 }));
  const denied = await askModel('hello', 'test-credential');
  assert.equal(denied.ok, false);
  assert.ok(!denied.message.includes('private provider response'));
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ status: 'incomplete', output: [] })));
  assert.equal((await askModel('hello', 'test-credential')).ok, false);
});

test('Speech rejects arbitrary endpoints and non-WAV input before any network call', async (t) => {
  t.after(() => mock.restoreAll());
  const fetchMock = mock.method(globalThis, 'fetch', () => { throw new Error('must not call'); });
  assert.equal((await recognizeSpeech('YWJj', 'https://example.com/', 'test-credential')).ok, false);
  assert.equal((await recognizeSpeech('YWJj', 'https://speech-demo.cognitiveservices.azure.com/', 'test-credential')).ok, false);
  assert.equal(fetchMock.mock.callCount(), 0);
});
