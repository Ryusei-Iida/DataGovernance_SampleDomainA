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
  for (const endpoint of [
    'https://japaneast.stt.speech.microsoft.com.attacker.example/',
    'https://user:password@japaneast.stt.speech.microsoft.com/',
    'http://japaneast.stt.speech.microsoft.com/',
    'https://japaneast.stt.speech.microsoft.com/?redirect=example.com',
    'https://japaneast.stt.speech.microsoft.com/api/projects/demo',
  ]) {
    assert.equal((await recognizeSpeech('YWJj', endpoint, 'test-credential')).ok, false);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('Speech routes custom and regional endpoints to their respective API paths', async (t) => {
  t.after(() => mock.restoreAll());
  const audio = Buffer.alloc(46);
  audio.write('RIFF', 0); audio.writeUInt32LE(38, 4);
  audio.write('WAVEfmt ', 8); audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(2, 40);
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    RecognitionStatus: 'Success', DisplayText: '分析を表示してください。',
  })));
  for (const [endpoint, path] of [
    ['https://speech-demo.cognitiveservices.azure.com/', '/stt/speech/recognition/conversation/cognitiveservices/v1'],
    ['https://japaneast.stt.speech.microsoft.com', '/speech/recognition/conversation/cognitiveservices/v1'],
  ]) {
    const result = await recognizeSpeech(audio.toString('base64'), endpoint, 'test-credential');
    assert.equal(result.ok, true);
    const [url, options] = fetchMock.mock.calls.at(-1).arguments;
    assert.equal(url.pathname, path);
    assert.equal(url.searchParams.get('language'), 'ja-JP');
    assert.equal(options.headers['Ocp-Apim-Subscription-Key'], 'test-credential');
    assert.deepEqual(options.body, audio);
  }
});
