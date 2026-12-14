import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createChapter } from './storage.js';
import { hashPasscode } from './auth.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function extractSessionCookie(res) {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/sw_session=[^;]+/);
  return m ? m[0] : '';
}

test('public passcode gate isolates per-friend study progress, tutor chats, uploads, and blocks admin/host-escape routes', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-public-sharing-'));
  const courseRoot = path.join(root, 'course');
  fs.mkdirSync(courseRoot);
  fs.writeFileSync(path.join(courseRoot, 'secret-note.txt'), 'private-raw-course-file');

  const chapter = createChapter(courseRoot, {
    title: '§4.1 不定积分的概念与性质',
    sectionKey: '4.1',
    unitId: 'unit_4',
    polished: '## 总览｜本节全貌\n\n导读\n\n## 一、原函数概念\n\n正文',
    visual: {
      sectionTitle: '§4.1',
      sources: [],
      graph: {
        layers: [{ id: 'l1', label: 'STAGE I', nodes: [{ id: 'n1', title: '原函数', mastery: 'new' }] }],
        edges: [],
      },
      problems: [
        {
          id: 'p1',
          label: '上手 #1',
          tier: 'warmup',
          source: '教材',
          statement: '求 $\\int 2x\\,\\mathrm{d}x$',
          status: 'todo',
        },
      ],
      pitfalls: [
        { id: 'pit1', title: '漏写 +C', symptom: '不定积分忘常数', checkAction: '末行查 +C', checked: false },
      ],
    },
  });

  const providerCalls = [];
  const mockProvider = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    providerCalls.push({ headers: req.headers, body: JSON.parse(body) });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const reply = body.includes('JSON 数组')
      ? '```json\n[{"label":"定向加练 #1","source":"自拟","statement":"求 $\\\\int 3x^2\\\\,\\\\mathrm{d}x$"}]\n```'
      : '这一步思路很稳！\n下次从哪里接：继续看凑微分';
    res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: reply } }] }) + '\n\ndata: [DONE]\n\n');
  });
  const apiPort = await listen(mockProvider);

  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));

  const configPath = path.join(root, 'config.json');
  const secretKey = 'mock-provider-credential';
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      aiTransport: 'api',
      courseRoot,
      port,
      atriEnabled: true,
      atriUserAddress: '主档案专用称呼',
      codexApiProtocol: 'chat-completions',
      codexApiBaseUrl: `http://127.0.0.1:${apiPort}/v1`,
      codexApiKey: secretKey,
      codexModel: 'test-model',
      agyApiProtocol: 'chat-completions',
      agyApiBaseUrl: `http://127.0.0.1:${apiPort}/v1`,
      agyApiKey: secretKey,
      agyModel: 'test-model',
      agyTutorModel: 'test-tutor',
      ownerProfileName: '主档案',
      sitePasscodeHash: hashPasscode('friend-pass-2026'),
      adminPasscodeHash: hashPasscode('owner-admin-9999'),
      sessionSecret: 'a'.repeat(64),
    })
  );

  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: projectRoot,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      WORKBENCH_CONFIG: configPath,
      PORT: String(port),
      STUDY_BACKUP_DIR: path.join(root, 'backups'),
    },
  });
  let logs = '';
  child.stdout.on('data', (c) => { logs += c; });
  child.stderr.on('data', (c) => { logs += c; });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null) await once(child, 'exit');
    await new Promise((resolve) => mockProvider.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  for (let n = 0; !logs.includes('listening on'); n += 1) {
    if (n === 100 || child.exitCode !== null) throw new Error('Server failed to start: ' + logs);
    await delay(50);
  }

  async function apiCall(route, { method = 'GET', body, cookie = '', forwardedFor } = {}) {
    const headers = forwardedFor ? { 'X-Forwarded-For': forwardedFor, 'X-Forwarded-Proto': 'https' } : {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + route, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* SSE or plain */ }
    return { status: res.status, headers: res.headers, text, json, cookie: extractSessionCookie(res) || cookie };
  }

  // 1. Anonymous visitor cannot read chapters, config, or raw files, nor see friend profile names
  const anonSession = await apiCall('/api/auth/session');
  assert.equal(anonSession.status, 200);
  assert.equal(anonSession.json.authEnabled, true);
  assert.equal(anonSession.json.publicShareReady, true);
  assert.equal(anonSession.json.authenticated, false);
  assert.deepEqual(anonSession.json.profiles, []);

  assert.equal((await apiCall('/api/chapters')).status, 401);
  assert.equal((await apiCall('/api/config')).status, 401);
  assert.equal((await apiCall('/api/file-raw?path=secret-note.txt')).status, 401);

  // Wrong passcode fails with 401
  assert.equal((await apiCall('/api/auth/unlock', { method: 'POST', body: { passcode: 'wrong' } })).status, 401);

  // 2. Friend A ("示例甲") unlocks with site passcode and creates personal profile
  const unlockA = await apiCall('/api/auth/unlock', { method: 'POST', body: { passcode: 'friend-pass-2026' } });
  assert.equal(unlockA.status, 200);
  assert.doesNotMatch(unlockA.headers.get('set-cookie'), /; Secure\b/);
  assert.equal(unlockA.json.role, 'member');
  assert.equal(unlockA.json.profile, null);

  // Before picking a profile, chapter routes return 403 profileRequired
  const preProfile = await apiCall('/api/chapters', { cookie: unlockA.cookie });
  assert.equal(preProfile.status, 403);
  assert.equal(preProfile.json.profileRequired, true);

  // Friend cannot impersonate owner profile without admin passcode
  const tryOwner = await apiCall('/api/auth/select-profile', {
    method: 'POST',
    cookie: unlockA.cookie,
    body: { profileId: 'owner' },
  });
  assert.equal(tryOwner.status, 403);

  const createA = await apiCall('/api/auth/profiles', {
    method: 'POST',
    cookie: unlockA.cookie,
    body: { name: '示例甲' },
  });
  assert.equal(createA.status, 200);
  const cookieA = createA.cookie;
  assert.equal(createA.json.profile.name, '示例甲');

  // Friend A gets redacted config (no host paths, no base URLs, no keys) and is blocked from admin routes
  const cfgA = await apiCall('/api/config', { cookie: cookieA });
  assert.equal(cfgA.status, 200);
  assert.equal(cfgA.json.config.courseRoot, '');
  assert.equal(cfgA.json.config.codexApiBaseUrl, '');
  assert.equal(cfgA.json.status.agyReady, true);
  assert.equal(JSON.stringify(cfgA.json).includes(secretKey), false);

  assert.equal((await apiCall('/api/config', { method: 'PUT', cookie: cookieA, body: { agyModel: 'hacked' } })).status, 403);
  assert.equal((await apiCall(`/api/chapters/${chapter.id}`, { method: 'DELETE', cookie: cookieA })).status, 403);
  assert.equal((await apiCall('/api/tree', { cookie: cookieA })).status, 403);
  assert.equal((await apiCall('/api/file-raw?path=secret-note.txt', { cookie: cookieA })).status, 403);
  assert.equal((await apiCall('/api/run/antigravity', { method: 'POST', cookie: cookieA, body: { chapterId: chapter.id } })).status, 403);

  // 3. Friend A marks p1 mastered, completes chapter, uploads image to Tutor, generates extra drill, saves exam
  const progA = await apiCall(`/api/chapters/${chapter.id}/study-progress`, {
    method: 'POST',
    cookie: cookieA,
    body: { type: 'problem-status', problemId: 'p1', statement: '求 $\\int 2x\\,\\mathrm{d}x$', status: 'mastered' },
  });
  assert.equal(progA.status, 200);
  assert.equal(progA.json.chapter.visual.problems[0].status, 'mastered');

  await apiCall(`/api/chapters/${chapter.id}/section-progress`, {
    method: 'POST',
    cookie: cookieA,
    body: { sectionProgress: { 'sec-一-原函数概念': 'solid' } },
  });
  await apiCall(`/api/chapters/${chapter.id}/complete`, {
    method: 'POST',
    cookie: cookieA,
    body: { completed: true },
  });

  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  const tutorA = await apiCall('/api/run/tutor', {
    method: 'POST',
    cookie: cookieA,
    body: { chapterId: chapter.id, message: '帮我看这题', images: [{ dataUrl: tinyPng, filename: 'sample-a.png' }] },
  });
  assert.equal(tutorA.status, 200);
  assert.equal(tutorA.headers.get('x-accel-buffering'), 'no');
  assert.match(tutorA.text, /这一步思路很稳/);
  // Verify Atri prompt addressed Friend A ("示例甲"), NOT owner's personal "主档案专用称呼"
  const firstCallStr = JSON.stringify(providerCalls[0].body);
  assert.ok(firstCallStr.includes('示例甲'));
  assert.ok(!firstCallStr.includes('主档案专用称呼'));

  const extraA = await apiCall(`/api/chapters/${chapter.id}/extra-drill`, {
    method: 'POST',
    cookie: cookieA,
    body: { focusNote: '幂函数积分' },
  });
  assert.equal(extraA.status, 200);
  assert.equal(extraA.json.chapter.visual.problems.length, 2);

  await apiCall('/api/exam/results', {
    method: 'POST',
    cookie: cookieA,
    body: {
      score: 96,
      durationMinutes: 45,
      usedMinutes: 30,
      items: [{ chapterId: chapter.id, chapterTitle: chapter.title, problemId: 'p1', label: '上手 #1', points: 100, earned: 96 }],
    },
  });

  const detailA = (await apiCall(`/api/chapters/${chapter.id}`, { cookie: cookieA })).json.chapter;
  const uploadFileA = detailA.tutorMessages[0].images[0];
  assert.equal((await apiCall(`/api/chapters/${chapter.id}/uploads/${uploadFileA}`, { cookie: cookieA })).status, 200);

  // 4. Friend B ("示例乙") logs in and has a 100% clean, independent slate!
  const unlockB = await apiCall('/api/auth/unlock', { method: 'POST', body: { passcode: 'friend-pass-2026' } });
  const createB = await apiCall('/api/auth/profiles', {
    method: 'POST',
    cookie: unlockB.cookie,
    body: { name: '示例乙' },
  });
  const cookieB = createB.cookie;

  const detailB = (await apiCall(`/api/chapters/${chapter.id}`, { cookie: cookieB })).json.chapter;
  assert.equal(detailB.visual.problems.length, 1, 'Friend A extra drill must not pollute Friend B');
  assert.equal(detailB.visual.problems[0].status, 'todo', 'Friend B problem status starts fresh');
  assert.equal(detailB.completedAt, null, 'Friend B completion state starts fresh');
  assert.deepEqual(detailB.sectionProgress, {}, 'Friend B section progress starts fresh');
  assert.equal(detailB.resumeNote, '', 'Friend B resumeNote starts fresh');
  assert.equal(detailB.tutorMessages.length, 0, 'Friend B tutor chat starts empty');
  // Friend B cannot read Friend A's uploaded handwriting photo!
  assert.equal((await apiCall(`/api/chapters/${chapter.id}/uploads/${uploadFileA}`, { cookie: cookieB })).status, 404);

  const examB = await apiCall('/api/exam/pool', { cookie: cookieB });
  assert.equal(examB.json.results.length, 0, 'Friend B exam history is isolated');

  const overviewA = await apiCall('/api/study/overview', { cookie: cookieA });
  const overviewB = await apiCall('/api/study/overview', { cookie: cookieB });
  assert.equal(overviewA.json.chapters[0].problemMastered, 1);
  assert.equal(overviewB.json.chapters[0].problemMastered, 0);

  // 5. Owner unlocks with adminPasscode -> enters 'owner' profile directly + path lock + key-theft protection
  const unlockAdmin = await apiCall('/api/auth/unlock', {
    method: 'POST',
    body: { passcode: 'owner-admin-9999' },
  });
  assert.equal(unlockAdmin.status, 200);
  assert.equal(unlockAdmin.json.role, 'admin');
  assert.equal(unlockAdmin.json.profile.id, 'owner');
  const adminCookie = unlockAdmin.cookie;

  // Owner's own progress is untouched by Friend A
  const detailOwner = (await apiCall(`/api/chapters/${chapter.id}`, { cookie: adminCookie })).json.chapter;
  assert.equal(detailOwner.visual.problems[0].status, 'todo');
  assert.equal(detailOwner.completedAt, null);

  // Even admin cannot change courseRoot or atriDir over HTTP while public gate is enabled
  const tryMoveRoot = await apiCall('/api/config', {
    method: 'PUT',
    cookie: adminCookie,
    body: { courseRoot: root },
  });
  assert.equal(tryMoveRoot.status, 403);

  // Changing BaseUrl to a private/local IP while public gate is active is blocked (SSRF protection)
  const tryPrivateBase = await apiCall('/api/config', {
    method: 'PUT',
    cookie: adminCookie,
    body: { agyApiBaseUrl: 'http://192.168.0.1/v1' },
  });
  assert.equal(tryPrivateBase.status, 400);

  // Changing BaseUrl to a new external host without supplying a new key automatically wipes the saved key!
  const changeBase = await apiCall('/api/config', {
    method: 'PUT',
    cookie: adminCookie,
    body: { codexApiBaseUrl: 'https://api.new-provider.example/v1' },
  });
  assert.equal(changeBase.status, 200);
  assert.equal(changeBase.json.config.codexApiKeyConfigured, false);
  const storedRaw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  assert.equal(storedRaw.codexApiKey, '');

  // Rotating site passcode immediately invalidates Friend A's old session cookie
  const rotatePass = await apiCall('/api/config', {
    method: 'PUT',
    cookie: adminCookie,
    body: { sitePasscode: 'new-friend-pass-2027' },
  });
  assert.equal(rotatePass.status, 200);
  assert.equal((await apiCall('/api/chapters', { cookie: cookieA })).status, 401);
  // While the admin's refreshed cookie continues working seamlessly
  assert.equal((await apiCall('/api/chapters', { cookie: rotatePass.cookie })).status, 200);

  await t.test('loopback proxy sets Secure cookies and limits each client by the trusted end of the IP chain', async () => {
    const forwardedUnlock = (passcode, forwardedFor) => apiCall('/api/auth/unlock', { method: 'POST', body: { passcode }, forwardedFor });
    for (let n = 1; n <= 12; n++) {
      assert.equal((await forwardedUnlock('wrong', `198.51.100.${n}, 192.0.2.11`)).status, 401);
    }
    assert.equal((await forwardedUnlock('wrong', '198.51.100.99, 192.0.2.11')).status, 429);
    const otherClient = await forwardedUnlock('owner-admin-9999', '192.0.2.12');
    assert.equal(otherClient.status, 200);
    assert.match(otherClient.headers.get('set-cookie'), /; Secure\b/);
  });

  await t.test('proxy traffic fails closed when either sharing passcode is removed', async () => {
    const current = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    fs.writeFileSync(configPath, JSON.stringify({ ...current, sitePasscodeHash: '' }));
    assert.equal((await apiCall('/api/chapters', { forwardedFor: '192.0.2.12' })).status, 503);
    fs.writeFileSync(configPath, JSON.stringify({ ...current, sitePasscodeHash: '', adminPasscodeHash: '' }));
    assert.equal((await apiCall('/api/auth/session', { forwardedFor: '192.0.2.12' })).status, 503);
    const local = await apiCall('/api/auth/session');
    assert.equal(local.json.publicShareReady, false);
    assert.equal(local.json.authenticated, true);
  });
});
