import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createChapter } from './storage.js';
import { buildTutorHistory } from './tutorContext.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

test('API settings redact secrets and tutor routes send local history and image bytes without a client session', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-api-routes-'));
  const courseRoot = path.join(root, 'course');
  fs.mkdirSync(courseRoot);
  const chapter = createChapter(courseRoot, { title: '§4.3 分部积分法', sectionKey: '4.3' });
  const requests = [];
  let pendingCancellation;
  const cancelledVisual = { sectionTitle: '取消回归', sources: [], graph: { layers: [], edges: [] }, problems: [], pitfalls: [] };
  const mock = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (body.includes('取消回归')) {
      const partial = body.includes('结构化抽取器') ? cancelledVisual
        : [{ label: '加练', source: '自拟', statement: '求积分', keySteps: '答案' }];
      res.write('data: '+JSON.stringify({ choices: [{ delta: { content: JSON.stringify(partial) } }] })+'\n\n');
      res.on('close', () => pendingCancellation.closed());
      pendingCancellation.received();
      return;
    }
    res.end('data: '+JSON.stringify({ choices: [{ delta: { content: '先看你的第一行。' } }] })+'\n\ndata: [DONE]\n\n');
  });
  const apiPort = await listen(mock);
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  const configPath = path.join(root, 'config.json');
  const apiKey = 'fake-route-key-never-returned';
  fs.writeFileSync(configPath, JSON.stringify({
    courseRoot, port, atriEnabled: false, chapterCapstone: false,
    codexApiProtocol: 'chat-completions', codexApiBaseUrl: `http://127.0.0.1:${apiPort}/v1`, codexApiKey: apiKey, codexModel: 'test-model',
    agyApiProtocol: 'chat-completions', agyApiBaseUrl: `http://127.0.0.1:${apiPort}/v1`, agyApiKey: apiKey, agyModel: 'test-model', agyTutorModel: 'test-tutor',
  }));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WORKBENCH_CONFIG: configPath, PORT: String(port), STUDY_BACKUP_DIR: path.join(root, 'backups') },
  });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null) await once(child, 'exit');
    await new Promise(resolve => mock.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  for (let n = 0; !logs.includes('listening on'); n++) {
    if (n === 100 || child.exitCode !== null) throw Error('API test server failed to start: '+logs);
    await delay(50);
  }
  async function request(route, body, method = 'POST') {
    const res = await fetch(base+route, body === undefined ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(res.status, 200, await (res.status === 200 ? Promise.resolve('') : res.text()));
    return res.text();
  }
  const status = await request('/api/config');
  assert.ok(!status.includes(apiKey));
  assert.equal(JSON.parse(status).status.codexReady, true);
  const saved = await request('/api/config', { codexEffort: 'low', agyApiKey: '' }, 'PUT');
  assert.ok(!saved.includes(apiKey));
  assert.equal(JSON.parse(saved).config.agyApiKeyConfigured, true);
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  const first = await request('/api/run/tutor', { chapterId: chapter.id, message: '请看这行。', images: [{ dataUrl: image, filename: 'work.png' }] });
  assert.match(first, /"type":"done"/);
  assert.match(first, /先看你的第一行/);
  const second = await request('/api/run/tutor', { chapterId: chapter.id, message: '接着刚才那一步。' });
  assert.match(second, /"cancelled":false/);
  assert.equal(requests.length, 2);
  const history = requests[1].messages;
  assert.ok(history.some(message => message.role === 'assistant' && JSON.stringify(message.content).includes('先看你的第一行')));
  assert.ok(history.some(message => message.role === 'user' && JSON.stringify(message.content).includes('data:image/png;base64,')));
  assert.equal(history.filter(message => JSON.stringify(message.content).includes('接着刚才那一步')).length, 1);
  assert.ok(!JSON.stringify(requests).includes('read_file'));
  await request('/api/run/tutor', { chapterId: chapter.id, message: '从这里重新开始。', resetSession: true });
  assert.equal(requests[2].messages.filter(message => message.role === 'assistant').length, 0);
  await request('/api/run/tutor', { chapterId: chapter.id, message: '新对话下一步。' });
  assert.equal(requests[3].messages.filter(message => message.role === 'assistant').length, 1);
  assert.ok(!JSON.stringify(requests[3].messages).includes('请看这行。'));
  for (const action of ['extract-visual', 'extra-drill']) {
    const cancelledChapter = createChapter(courseRoot, { title: '§4.3 取消回归', sectionKey: '4.3', blueprint: '取消回归用骨架正文' });
    let received, closed;
    const receivedChunk = new Promise(resolve => { received = resolve; });
    const closedProvider = new Promise(resolve => { closed = resolve; });
    pendingCancellation = { received, closed };
    const controller = new AbortController();
    const result = fetch(base+'/api/chapters/'+cancelledChapter.id+'/'+action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: true, focusNote: '取消回归' }), signal: controller.signal,
    });
    await receivedChunk;
    controller.abort();
    await assert.rejects(result, { name: 'AbortError' });
    await Promise.race([closedProvider, delay(2000).then(() => { throw Error('Provider request was not cancelled'); })]);
    const savedChapter = JSON.parse(await request('/api/chapters/'+cancelledChapter.id)).chapter;
    assert.ok(!savedChapter.visual, 'A cancelled response must not create a problem list');
  }
  assert.equal((await fetch(base+'/api/codex/threads')).status, 404);
});

test('tutor history uses chapter uploads and includes quotation context without arbitrary filesystem paths', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-api-history-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const chapter = createChapter(root, { title: '§4.3' });
  const history = buildTutorHistory(root, { ...chapter, tutorMessages: [
    { role: 'user', text: '我卡在这里', quote: '求积分', problemLabel: '上手 #1', images: ['../../outside.png'] },
    { role: 'assistant', text: '先选 u。' },
  ] });
  assert.equal(history.length, 2);
  assert.match(history[0].content, /求积分/);
  assert.equal(history[0].imagePaths, undefined);
});
