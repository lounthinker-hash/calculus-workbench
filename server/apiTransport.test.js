import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { streamApiText } from './apiTransport.js';
import { cancelRun, runCodexTask, runWarmTutorTurn, warmupTutorWorker } from './engines.js';

async function server(t, handler) {
  const app = http.createServer(handler);
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(async () => { app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); });
  return `http://127.0.0.1:${app.address().port}/v1`;
}
const event = value => `data: ${JSON.stringify(value)}\r\n\r\n`;
const requestOptions = baseUrl => ({ baseUrl, protocol: 'responses', model: 'gpt-6.2-astra', effort: 'max', apiKey: 'fake-test-key', prompt: '本轮问题' });

test('all three protocols send local image bytes and explicit conversation history', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-api-wire-'));
  const image = path.join(root, 'work.png');
  fs.writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const protocol of ['responses', 'chat-completions', 'gemini']) {
    await t.test(protocol, async sub => {
      let received;
      const baseUrl = await server(sub, async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        received = { body: JSON.parse(raw), url: req.url, headers: req.headers };
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        if (protocol === 'responses') res.end(event({ type: 'response.output_text.delta', delta: '你好' }) + event({ type: 'response.completed', response: { status: 'completed' } }));
        if (protocol === 'chat-completions') res.end(event({ choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n');
        if (protocol === 'gemini') res.end(event({ candidates: [{ content: { parts: [{ text: 'internal thought', thought: true }, { text: '你好' }] }, finishReason: 'STOP' }] }));
      });
      const text = await streamApiText({ ...requestOptions(baseUrl), protocol, imagePaths: [image], messages: [
        { role: 'system', content: '陪学规则' }, { role: 'user', content: '上一问', imagePaths: [image] },
        { role: 'assistant', content: '上一答' },
      ] });
      assert.equal(text, '你好');
      assert.ok(!JSON.stringify(received).includes(root));
      if (protocol === 'responses') {
        assert.equal(received.url, '/v1/responses');
        assert.equal(received.headers.authorization, 'Bearer fake-test-key');
        assert.equal(received.body.input[2].content[0].type, 'output_text');
        assert.equal(received.body.input[3].content[1].type, 'input_image');
        assert.equal(received.body.reasoning.effort, 'max');
        assert.equal(received.body.store, false);
        assert.ok(!('previous_response_id' in received.body));
      } else if (protocol === 'chat-completions') {
        assert.equal(received.url, '/v1/chat/completions');
        assert.equal(received.body.messages[3].content[1].image_url.url, 'data:image/png;base64,iVBORw==');
        assert.equal(received.body.reasoning_effort, 'max');
      } else {
        assert.equal(received.headers['x-goog-api-key'], 'fake-test-key');
        assert.equal(received.body.systemInstruction.parts[0].text, '陪学规则');
        assert.equal(received.body.contents[1].role, 'model');
        assert.equal(received.body.contents[2].parts[1].inlineData.mimeType, 'image/png');
      }
    });
  }
});

test('SSE survives UTF-8, CRLF and final-event splits', async t => {
  const chunks = [];
  const baseUrl = await server(t, async (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const bytes = Buffer.from(': heartbeat\r\n\r\n' + event({ type: 'response.output_text.delta', delta: '你好🙂' }) +
      'event: response.completed\r\ndata: '+JSON.stringify({ type: 'response.completed', response: { status: 'completed' } }));
    for (let i = 0; i < bytes.length; i += 3) { res.write(bytes.subarray(i, i + 3)); await delay(1); }
    res.end();
  });
  const text = await streamApiText({ ...requestOptions(baseUrl), onDelta: part => chunks.push(part) });
  assert.equal(text, '你好🙂');
  assert.equal(chunks.join(''), text);
});

test('incomplete, provider errors and prematurely closed responses reject partial drafts', async t => {
  const scenarios = [
    ['responses', event({ type: 'response.output_text.delta', delta: '半篇讲义' }), /中断/],
    ['responses', event({ type: 'response.incomplete', response: { status: 'incomplete' } }), /未完成/],
    ['responses', event({ type: 'response.failed', response: { error: { message: 'fake-test-key' } } }), /生成错误/],
    ['chat-completions', event({ choices: [{ delta: { content: '半篇' }, finish_reason: 'length' }] }), /未完成/],
    ['gemini', event({ candidates: [{ content: { parts: [{ text: '半篇' }] }, finishReason: 'MAX_TOKENS' }] }), /未完成/],
    ['gemini', event({ promptFeedback: { blockReason: 'SAFETY' } }), /拒绝/],
  ];
  for (const [protocol, wire, expected] of scenarios) {
    await t.test(protocol+' '+expected, async sub => {
      const baseUrl = await server(sub, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(wire); });
      await assert.rejects(streamApiText({ ...requestOptions(baseUrl), protocol }), error => {
        assert.match(error.message, expected); assert.ok(!error.message.includes('fake-test-key')); return true;
      });
    });
  }
});

test('HTTP failures redact provider body and cancellation aborts one request without retry', async t => {
  const rejected = await server(t, (_req, res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'secret-fake-test-key' })); });
  await assert.rejects(streamApiText(requestOptions(rejected)), error => /HTTP 401/.test(error.message) && !error.message.includes('secret'));
  let calls = 0;
  const slow = await server(t, (_req, res) => { calls++; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(event({ type: 'response.output_text.delta', delta: '一部分' })); });
  const config = { codexApiProtocol: 'responses', codexApiBaseUrl: slow, codexApiKey: 'fake-key', codexModel: 'test' };
  let gotPartial;
  const partial = new Promise(resolve => { gotPartial = resolve; });
  const run = runCodexTask({ config, prompt: '生成', resumeSessionId: 'old-login-thread', onEvent: ev => { if (ev.type === 'delta') gotPartial(); } });
  await partial;
  assert.equal(cancelRun(run.runId), true);
  const result = await run.promise;
  assert.equal(result.cancelled, true);
  assert.equal(result.text, '一部分');
  assert.equal(result.threadId, null);
  assert.equal(calls, 1);
  assert.equal(cancelRun(run.runId), false);
});

test('JSON response fallback and tutor readiness require no client authorization', async t => {
  let calls = 0;
  const baseUrl = await server(t, async (req, res) => {
    calls++; for await (const _chunk of req) { /* consume */ }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'API 陪学答复' }, finish_reason: 'stop' }] }));
  });
  const config = { agyApiProtocol: 'chat-completions', agyApiBaseUrl: baseUrl, agyApiKey: 'fake-key', agyModel: 'tutor-test' };
  assert.equal(warmupTutorWorker({ config }), 'ready');
  assert.equal(calls, 0);
  const run = runWarmTutorTurn({ config, chapterId: 'chapter-1', prompt: '这一行对吗', conversationId: 'old-auth-thread' });
  const result = await run.promise;
  assert.equal(result.text, 'API 陪学答复');
  assert.equal(result.conversationId, null);
  assert.equal(calls, 1);
});


const anthropicEvent = value => `event: ${value.type}\r\ndata: ${JSON.stringify(value)}\r\n\r\n`;
const anthropicReply = text =>
  anthropicEvent({ type: 'message_start', message: { type: 'message', role: 'assistant', content: [] } }) +
  anthropicEvent({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }) +
  anthropicEvent({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }) +
  anthropicEvent({ type: 'content_block_stop', index: 0 }) +
  anthropicEvent({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) +
  anthropicEvent({ type: 'message_stop' });

test('Anthropic Messages carries system instructions, multiple turns, images and fragmented text', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-api-anthropic-'));
  const image = path.join(root, 'solution.png');
  fs.writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let received;
  const baseUrl = await server(t, async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    received = { body: JSON.parse(raw), url: req.url, headers: req.headers };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const wire = anthropicEvent({ type: 'message_start', message: { type: 'message', content: [] } }) +
      anthropicEvent({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }) +
      anthropicEvent({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'internal thought' } }) +
      anthropicEvent({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'internal signature' } }) +
      anthropicEvent({ type: 'content_block_stop', index: 0 }) +
      anthropicEvent({ type: 'ping' }) +
      anthropicEvent({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '你' } }) +
      anthropicEvent({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '好🙂' } }) +
      anthropicEvent({ type: 'content_block_stop', index: 1 }) +
      anthropicEvent({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) +
      anthropicEvent({ type: 'message_stop' }).trimEnd();
    const bytes = Buffer.from(wire);
    for (let i = 0; i < bytes.length; i += 3) {
      res.write(bytes.subarray(i, i + 3));
      await delay(1);
    }
    res.end();
  });
  const deltas = [];
  const text = await streamApiText({
    ...requestOptions(baseUrl), protocol: 'anthropic', model: 'claude-test', maxTokens: 32,
    messages: [
      { role: 'system', content: '数学规则' },
      { role: 'developer', content: '不提前给出答案' },
      { role: 'user', content: '上一问', imagePaths: [image] },
      { role: 'assistant', content: '上一答' },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/diagram.png' } }, { type: 'text', text: '再一问' }] },
      { role: 'assistant', content: '再一答' },
    ],
    imagePaths: [image], onDelta: delta => deltas.push(delta),
  });
  assert.equal(text, '你好🙂');
  assert.equal(deltas.join(''), text);
  assert.equal(received.url, '/v1/messages');
  assert.equal(received.headers['x-api-key'], 'fake-test-key');
  assert.equal(received.headers['anthropic-version'], '2023-06-01');
  assert.equal(received.headers.authorization, undefined);
  assert.equal(received.body.model, 'claude-test');
  assert.equal(received.body.max_tokens, 32);
  assert.deepEqual(received.body.system, [{ type: 'text', text: '数学规则' }, { type: 'text', text: '不提前给出答案' }]);
  assert.deepEqual(received.body.messages.map(message => message.role), ['user', 'assistant', 'user', 'assistant', 'user']);
  assert.deepEqual(received.body.messages[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw==' } });
  assert.deepEqual(received.body.messages[2].content[0], { type: 'image', source: { type: 'url', url: 'https://example.com/diagram.png' } });
  assert.deepEqual(received.body.messages[4].content[1], received.body.messages[0].content[1]);
  assert.equal(received.body.messages[4].content[0].text, '本轮问题');
  assert.equal(received.body.stream, true);
  assert.ok(!('reasoning' in received.body));
  assert.ok(!JSON.stringify(received).includes(root));
});

test('Anthropic rejects incomplete replies and provider errors without exposing provider text', async t => {
  const partial = anthropicEvent({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '部分讲义' } });
  const scenarios = [
    ['disconnected', partial, /中断/],
    ['no message_stop', partial + anthropicEvent({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }), /中断/],
    ['no stop reason', partial + anthropicEvent({ type: 'message_stop' }), /未完成/],
    ['max_tokens', partial + anthropicEvent({ type: 'message_delta', delta: { stop_reason: 'max_tokens' } }) + anthropicEvent({ type: 'message_stop' }), /未完成/],
    ['tool_use', partial + anthropicEvent({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }), /未完成/],
    ['refusal', partial + anthropicEvent({ type: 'message_delta', delta: { stop_reason: 'refusal' } }), /未完成/],
    ['error', partial + anthropicEvent({ type: 'error', error: { message: 'secret-fake-test-key' } }), /生成错误/],
  ];
  for (const [name, wire, expected] of scenarios) {
    await t.test(name, async sub => {
      const baseUrl = await server(sub, (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(wire);
      });
      await assert.rejects(
        streamApiText({ ...requestOptions(baseUrl), protocol: 'anthropic', model: 'claude-test' }),
        error => expected.test(error.message) && !error.message.includes('fake-test-key')
      );
    });
  }
});

test('Anthropic JSON fallback uses a bounded default and requires a complete text message', async t => {
  let received;
  const baseUrl = await server(t, async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    received = JSON.parse(raw);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'message', role: 'assistant', stop_reason: 'end_turn',
      content: [{ type: 'thinking', thinking: 'internal' }, { type: 'text', text: '完整答复' }] }));
  });
  assert.equal(await streamApiText({ ...requestOptions(baseUrl), protocol: 'anthropic', model: 'claude-test' }), '完整答复');
  assert.equal(received.max_tokens, 16384);
  const limited = await server(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'message', content: [{ type: 'text', text: '半篇' }], stop_reason: 'max_tokens' }));
  });
  await assert.rejects(streamApiText({ ...requestOptions(limited), protocol: 'anthropic', model: 'claude-test' }), /未完成/);
});

test('Anthropic cancellation aborts the single API request and redacts HTTP errors', async t => {
  let calls = 0;
  let partialResolve;
  const partial = new Promise(resolve => { partialResolve = resolve; });
  const slow = await server(t, (_req, res) => {
    calls++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(anthropicEvent({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '正在写' } }));
  });
  const config = { agyApiProtocol: 'anthropic', agyApiBaseUrl: slow, agyApiKey: 'fake-key', agyModel: 'claude-test' };
  const run = runWarmTutorTurn({ config, prompt: '检查', onEvent: ev => { if (ev.type === 'delta') partialResolve(); } });
  await partial;
  assert.equal(cancelRun(run.runId), true);
  const result = await run.promise;
  assert.equal(result.cancelled, true);
  assert.equal(result.text, '正在写');
  assert.equal(calls, 1);
  const rejected = await server(t, (_req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'secret-fake-test-key' } }));
  });
  await assert.rejects(streamApiText({ ...requestOptions(rejected), protocol: 'anthropic', model: 'claude-test' }),
    error => /HTTP 401/.test(error.message) && !error.message.includes('secret'));
});
