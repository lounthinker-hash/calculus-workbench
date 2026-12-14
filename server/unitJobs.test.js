import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyLectureFixes, parseVerifyFixes, summarizeVerifyReport } from './generation.js';
import { createChapter, getChapter, listChapters, updateChapter } from './storage.js';
import { createSourceGuard } from './sourceGuard.js';
import { findNextSection, getLearningPath, readUnits, writeUnits } from './units.js';
import {
  cancelActiveJob,
  getActiveJobPromiseForTests,
  getJobsState,
  recoverInterruptedJobs,
  resetJobsForTests,
  startJob,
} from './unitJobs.js';

function temporaryCourse(t) {
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'study-workbench-jobs-'));
  t.after(() => {
    resetJobsForTests();
    const resolved = fs.realpathSync.native(root);
    assert.equal(path.dirname(resolved), parent);
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  return root;
}

function visualJson(title, problemId = 'p1') {
  return JSON.stringify({
    sectionTitle: title,
    sources: [{ category: '课本', ref: '教材同型例题' }],
    graph: {
      layers: [{ id: 'l1', label: 'STAGE I', tone: 'slate', nodes: [{ id: 'n1', title: '核心', mastery: 'new' }] }],
      edges: [],
    },
    problems: [
      { id: problemId, label: '上手 #1', tier: 'warmup', source: '教材同型', statement: '求 $\\\\int x\\\\,dx$', keySteps: '答案 x^2', status: 'todo' },
    ],
    pitfalls: [{ id: 'pit1', title: '漏 C', checkAction: '末尾补 +C', checked: false, category: 'mistake' }],
  });
}

/** Stub engines: route by the role line at the top of each prompt. */
function makeStubs({ failOn = null, failMessage = 'boom' } = {}) {
  const calls = [];
  let n = 0;
  const respond = (engine, prompt) => {
    n += 1;
    const role = prompt.split('\n')[0];
    const titleMatch = prompt.match(/当前小节：(.+)/) || prompt.match(/【当前章节】(.+)/);
    const title = titleMatch ? titleMatch[1].trim() : '';
    calls.push({ engine, role, title, prompt });
    if (failOn && failOn(engine, role, title)) {
      return { runId: `stub_${n}`, promise: Promise.reject(new Error(failMessage)) };
    }
    let text;
    if (role.includes('整章备课总控')) text = '## 本章导读\n本章讲不定积分。\n## 分节备课分配\n| 小节 | 分点 |';
    else if (role.includes('本章综合总控')) text = `# 本章综合\n\n\`\`\`workbench-blueprint\n${visualJson('本章综合', 'cap1')}\n\`\`\``;
    else if (role.includes('教研与选题引擎')) text = `# ${title} 骨架\n\n\`\`\`workbench-blueprint\n${visualJson(title)}\n\`\`\``;
    else if (role.includes('独立校验引擎')) {
      text = [
        '## 校验结论',
        '发现 2 处问题（高 1，低 1）。',
        '## 问题清单',
        '1. 严重度：高｜一、｜积分常数漏写｜补 +C',
        '2. 严重度：低｜第 1 题｜答案写法｜改为 x^2/2+C',
        '```workbench-fixes',
        JSON.stringify({
          lectureFixes: [
            { find: '结果为 x^2', replace: '结果为 $\\frac{x^2}{2}+C$' },
            { find: '不存在的原文', replace: '随便' },
          ],
          problemFixes: [{ id: 'p1', source: '自拟', keySteps: '答案 x^2/2 + C' }],
        }),
        '```',
      ].join('\n');
    } else text = `## 总览｜${title}\n正文。结果为 x^2。\n## 一、要点\n内容\n## 总结｜收束\n对比表`;
    return { runId: `stub_${n}`, promise: Promise.resolve({ cancelled: false, text, threadId: 'th', conversationId: 'cv' }) };
  };
  return {
    calls,
    deps: {
      config: { codexModel: 'm', codexEffort: 'high', agyModel: 'a', agyEffort: 'high', chapterCapstone: true },
      codexRunner: ({ prompt }) => respond('codex', prompt),
      agyRunner: ({ prompt }) => respond('agy', prompt),
      cancelFn: () => true,
    },
  };
}

test('generate job builds the whole chapter: outline, every section, then the capstone', async (t) => {
  const root = temporaryCourse(t);
  const textbookDir = path.join(root, 'workbench', 'references', 'textbook', '第四章');
  fs.mkdirSync(textbookDir, { recursive: true });
  fs.writeFileSync(path.join(textbookDir, '4.1_不定积分的概念与性质.md'), '# §4.1 不定积分的概念与性质\n', 'utf8');
  // Keep the chapter small: 2 planned sections.
  const units = readUnits(root).map((u) =>
    u.id === 'unit_4' ? { ...u, plan: [{ key: '4.1', title: '不定积分的概念与性质' }, { key: '4.2', title: '换元积分法' }] } : u
  );
  writeUnits(root, units);
  const { calls, deps } = makeStubs();

  const res = startJob(root, { kind: 'generate', unitId: 'unit_4' }, deps);
  assert.equal(res.started, true);
  assert.equal(res.job.items.length, 3); // 4.1, 4.2, capstone
  const summary = await getActiveJobPromiseForTests();
  assert.equal(summary.state, 'done');
  assert.equal(summary.doneCount, 3);

  // outline (codex) + 2 × (codex blueprint + agy lecture) + capstone (codex + agy)
  assert.deepEqual(
    calls.map((c) => c.engine),
    ['codex', 'codex', 'agy', 'codex', 'agy', 'codex', 'agy']
  );
  assert.match(calls[1].prompt, /同济大学数学系《高等数学》（第八版）上册/);
  for (const i of [0, 1, 2, 5, 6]) assert.match(calls[i].prompt, /4\.1_不定积分的概念与性质\.md/);
  for (const i of [3, 4]) assert.doesNotMatch(calls[i].prompt, /4\.1_不定积分的概念与性质\.md/);
  assert.match(calls[1].prompt, /本章讲不定积分/, 'section prompts carry the chapter outline');
  assert.match(calls[3].prompt, /上一节：§4\.1/);

  const unit4 = readUnits(root).find((u) => u.id === 'unit_4');
  assert.match(unit4.overviewNote, /本章导读/);
  assert.ok(unit4.capstoneChapterId);

  const pathUnit = getLearningPath(root).units.find((u) => u.id === 'unit_4');
  assert.equal(pathUnit.generatedCount, 2);
  for (const sec of pathUnit.sections) {
    const ch = getChapter(root, sec.chapterId);
    assert.equal(ch.gen.state, 'done');
    assert.ok(ch.visual?.problems?.length === 1);
    assert.match(ch.polished, /## 总览/);
  }
  const cap = getChapter(root, unit4.capstoneChapterId);
  assert.equal(cap.kind, 'capstone');
  assert.equal(cap.sectionKey, '4.99');
  assert.equal(cap.visual.problems[0].id, 'cap1');

  // Flow: last section → capstone → next chapter.
  const last = pathUnit.sections[pathUnit.sections.length - 1];
  const toCap = findNextSection(root, last.chapterId);
  assert.equal(toCap.kind, 'chapter');
  assert.equal(toCap.chapterId, cap.id);
  assert.equal(findNextSection(root, cap.id).unitId, 'unit_5');

  // Running again skips everything that is already complete.
  const again = startJob(root, { kind: 'generate', unitId: 'unit_4' }, deps);
  assert.equal(again.started, false);
  assert.match(again.last.message, /已经齐全/);
});

test('whole-unit jobs follow school scope while existing electives remain available individually', async (t) => {
  const root = temporaryCourse(t);
  const plan = [
    { key: '4.4', title: '有理函数积分' },
    { key: '4.5', title: '积分表的使用' },
    { key: '4.6', title: '自选课内小节' },
  ];
  writeUnits(root, readUnits(root).map((u) => u.id === 'unit_4' ? { ...u, plan } : u));
  const elective = createChapter(root, { title: '§4.5 积分表的使用', unitId: 'unit_4', sectionKey: '4.5', polished: '已有选读笔记' });
  const { calls, deps } = makeStubs();
  const generated = startJob(root, { kind: 'generate', unitId: 'unit_4' }, deps);
  assert.deepEqual(generated.job.items.map(item => item.sectionKey), ['4.4', '4.6', '4.99']);
  assert.equal((await getActiveJobPromiseForTests()).state, 'done');
  assert.doesNotMatch(calls[0].prompt, /积分表的使用/);
  assert.match(calls[1].prompt, /下一节：§4\.6 自选课内小节/);
  assert.match(calls[3].prompt, /上一节：§4\.4 有理函数积分/);
  assert.doesNotMatch(calls[5].prompt, /积分表的使用/);
  assert.match(calls[5].prompt, /§4\.6 自选课内小节/);
  assert.equal(getChapter(root, elective.id).polished, '已有选读笔记');
  assert.deepEqual(readUnits(root).find(u => u.id === 'unit_4').plan, plan);
  const single = startJob(root, { kind: 'generate', chapterIds: [elective.id] }, deps);
  assert.deepEqual(single.job.items.map(item => item.chapterId), [elective.id]);
  assert.equal((await getActiveJobPromiseForTests()).state, 'done');
});

test('a blueprint without usable problems is an error, is retryable and never overwrites a good one', async (t) => {
  const root = temporaryCourse(t);
  const ch = createChapter(root, { title: '§4.1 A', unitId: 'unit_4', sectionKey: '4.1' });
  const withReply = (text) => {
    const stubs = makeStubs();
    stubs.deps.codexRunner = () => ({ runId: 'x', promise: Promise.resolve({ text, threadId: 'th' }) });
    return stubs;
  };
  const noSteps = '```workbench-blueprint\n' + visualJson('A').replace('答案 x^2', '') + '\n```';
  for (const text of ['只有文字，没有题目', noSteps]) {
    const bad = withReply(text);
    startJob(root, { kind: 'generate', chapterIds: [ch.id] }, bad.deps);
    assert.equal((await getActiveJobPromiseForTests()).state, 'error');
    assert.equal(bad.calls.length, 0, 'no lecture is written from a bad blueprint');
    const after = getChapter(root, ch.id);
    assert.equal(after.gen.state, 'error');
    assert.equal(after.gen.error.errorKind, 'format');
    assert.ok(!after.polished?.trim());
  }
  const good = makeStubs();
  startJob(root, { kind: 'generate', chapterIds: [ch.id] }, good.deps);
  assert.equal((await getActiveJobPromiseForTests()).state, 'done');
  const saved = getChapter(root, ch.id).blueprint;
  // A section whose problems live only in visual.json is complete and is skipped.
  updateChapter(root, ch.id, { blueprint: '旧骨架，没有内嵌题目块' });
  assert.equal(startJob(root, { kind: 'generate', chapterIds: [ch.id] }, makeStubs().deps).started, false);
  updateChapter(root, ch.id, { blueprint: saved });
  startJob(root, { kind: 'generate', chapterIds: [ch.id], force: true }, withReply('坏输出').deps);
  assert.equal((await getActiveJobPromiseForTests()).state, 'error');
  assert.equal(getChapter(root, ch.id).blueprint, saved);
});

test('any change to protected sources stops the queue, even when the engine was cancelled', async (t) => {
  const root = temporaryCourse(t);
  writeUnits(root, readUnits(root).map((u) => (u.id === 'unit_4' ? { ...u, overviewNote: 'x' } : u)));
  const dir = path.join(root, 'workbench', 'references');
  fs.mkdirSync(dir, { recursive: true });
  const source = path.join(dir, '题目索引.md');
  fs.writeFileSync(source, '原文');
  for (const result of [{ text: '内容' }, { cancelled: true, text: '' }]) {
    const stubs = makeStubs();
    let runs = 0;
    stubs.deps.codexRunner = () => {
      runs += 1;
      fs.appendFileSync(source, '被改');
      return { runId: 'x', promise: Promise.resolve(result) };
    };
    startJob(root, { kind: 'generate', unitId: 'unit_4', includeCapstone: false }, stubs.deps);
    const summary = await getActiveJobPromiseForTests();
    assert.equal(summary.state, 'error');
    assert.match(summary.message, /原始资料被改动[\s\S]*题目索引/);
    assert.equal(runs, 1);
    assert.match(summary.items[0].error.message, /被修改 .*题目索引/);
    assert.ok(listChapters(root).filter((c) => c.unitId).every((c) => !getChapter(root, c.id).blueprint?.trim() && c.gen?.state !== 'queued'));
  }
  // The workbench's own writes are not protected sources.
  const guard = createSourceGuard(root);
  const before = await guard.snapshot();
  createChapter(root, { title: '工作台自己写的' });
  assert.deepEqual(guard.compare(before, await guard.snapshot()), []);
  fs.writeFileSync(path.join(dir, '新.md'), '1');
  fs.unlinkSync(source);
  assert.deepEqual(guard.compare(before, await guard.snapshot()).map((c) => c.type).sort(), ['新增', '被删除'].sort());
});

test('a failing section does not stop the chapter; fatal auth errors stop the queue', async (t) => {
  const root = temporaryCourse(t);
  const units = readUnits(root).map((u) =>
    u.id === 'unit_4'
      ? { ...u, overviewNote: '已有导读', plan: [{ key: '4.1', title: 'A' }, { key: '4.2', title: 'B' }, { key: '4.3', title: 'C' }] }
      : u
  );
  writeUnits(root, units);

  const flaky = makeStubs({ failOn: (engine, role, title) => engine === 'agy' && title.includes('§4.2') });
  startJob(root, { kind: 'generate', unitId: 'unit_4', includeCapstone: false }, flaky.deps);
  const summary = await getActiveJobPromiseForTests();
  assert.equal(summary.state, 'error');
  assert.equal(summary.doneCount, 2);
  assert.equal(summary.errorCount, 1);
  assert.ok(!flaky.calls.some((c) => c.role.includes('整章备课总控')), 'existing outline is reused');
  const failed = listChapters(root).find((c) => c.sectionKey === '4.2');
  assert.equal(failed.gen.state, 'error');
  // The blueprint step succeeded, so a retry only needs the lecture.
  const retry = makeStubs();
  startJob(root, { kind: 'generate', chapterIds: [failed.id], force: false }, retry.deps);
  await getActiveJobPromiseForTests();
  assert.deepEqual(retry.calls.map((c) => c.engine), ['agy']);
  assert.equal(getChapter(root, failed.id).gen.state, 'done');

  // Fatal: auth failure on the first section halts the remaining queue.
  const root2 = temporaryCourse(t);
  writeUnits(root2, readUnits(root2).map((u) => (u.id === 'unit_2' ? { ...u, overviewNote: 'x' } : u)));
  const auth = makeStubs({ failOn: () => true, failMessage: '401 Unauthorized: invalid API key' });
  startJob(root2, { kind: 'generate', unitId: 'unit_2', includeCapstone: false }, auth.deps);
  const fatal = await getActiveJobPromiseForTests();
  assert.equal(fatal.state, 'error');
  assert.equal(auth.calls.length, 1);
  assert.match(fatal.message, /API 密钥/);
  assert.ok(listChapters(root2).every((c) => c.gen?.state !== 'queued'));
});

test('only one job at a time, cancel stops it, restart recovery clears stale states', async (t) => {
  const root = temporaryCourse(t);
  writeUnits(root, readUnits(root).map((u) => (u.id === 'unit_4' ? { ...u, overviewNote: 'x' } : u)));
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const slow = makeStubs();
  slow.deps.codexRunner = () => ({
    runId: 'slow',
    promise: gate.then(() => ({ cancelled: true, text: '' })),
  });
  slow.deps.cancelFn = () => {
    release();
    return true;
  };
  startJob(root, { kind: 'generate', unitId: 'unit_4', includeCapstone: false }, slow.deps);
  assert.ok(getJobsState().active);
  assert.throws(() => startJob(root, { kind: 'verify', unitId: 'unit_4' }, slow.deps), /请等它完成/);
  assert.equal(cancelActiveJob(), true);
  const summary = await getActiveJobPromiseForTests();
  assert.equal(summary.state, 'cancelled');
  assert.equal(getJobsState().active, null);
  assert.ok(listChapters(root).every((c) => !c.gen || c.gen.state !== 'queued'));

  const c = listChapters(root).find((x) => x.sectionKey === '4.1');
  updateChapter(root, c.id, { gen: { state: 'running', step: 'lecture' }, verify: { state: 'running' }, touchUpdatedAt: false });
  assert.equal(recoverInterruptedJobs(root), 1);
  const after = getChapter(root, c.id);
  assert.equal(after.gen.state, 'error');
  assert.match(after.gen.error.errorTitle, /后端重启/);
  assert.equal(after.verify.state, 'error');
});

test('verify applies only exact, unique lecture fixes and problem fixes, and saves the report', async (t) => {
  const root = temporaryCourse(t);
  const ch = createChapter(root, {
    title: '§4.1 不定积分的概念与性质',
    unitId: 'unit_4',
    sectionKey: '4.1',
    blueprint: `# 骨架\n\n\`\`\`workbench-blueprint\n${visualJson('4.1')}\n\`\`\``,
    polished: '## 总览｜4.1\n正文。结果为 x^2。\n## 总结｜收束',
  });
  const { deps } = makeStubs();
  startJob(root, { kind: 'verify', chapterIds: [ch.id] }, deps);
  const summary = await getActiveJobPromiseForTests();
  assert.equal(summary.state, 'done');

  const after = getChapter(root, ch.id);
  assert.match(after.polished, /结果为 \$\\frac\{x\^2\}\{2\}\+C\$/);
  assert.equal(after.visual.problems[0].keySteps, '答案 x^2/2 + C');
  assert.equal(after.visual.problems[0].source, '自拟');
  assert.equal(after.verify.state, 'done');
  assert.equal(after.verify.fixed, 2);
  assert.equal(after.verify.unapplied, 1);
  assert.equal(after.verify.high, 1);
  assert.equal(after.verify.low, 1);
  assert.match(after.verifyReport, /校验结论/);
  assert.ok(after.history.some((h) => h.endsWith('_polished.md')), 'lecture snapshot kept before applying fixes');
});

test('verify helpers: tolerant fix parsing, unique-match replacement, severity summary', () => {
  const parsed = parseVerifyFixes('x\n```workbench-fixes\n{"lectureFixes":[{"find":"a","replace":"b"},],"problemFixes":[]}\n```');
  assert.equal(parsed.lectureFixes.length, 1);
  assert.equal(parseVerifyFixes('no block'), null);

  const r = applyLectureFixes('aa b a', [
    { find: 'a', replace: 'z' }, // ambiguous → skipped
    { find: 'b', replace: 'B' },
  ]);
  assert.equal(r.text, 'aa B a');
  assert.equal(r.applied, 1);
  assert.equal(r.skipped, 1);

  const s = summarizeVerifyReport('## 校验结论\n未发现问题。\n## 问题清单\n未发现问题');
  assert.equal(s.issues, 0);
  assert.equal(s.summary, '未发现问题。');

  const mixed = summarizeVerifyReport([
    '## 校验结论', '合计四项', '| 高 | 2 |',
    '## 问题清单',
    '1. **高｜分点四｜错误断言**。对照表还有“严重度：低”。',
    '2. **H** | 错引原稿', '| 3 | 严重度：M | 方法条件遗漏 |',
    '- [L] 题源格式',
    '## 原文核对', '| 高 | 与本次审计数量无关 |',
    '```workbench-fixes', '1. 严重度：中｜机器修正内容', '```',
  ].join('\n'));
  assert.deepEqual(mixed, { summary: '合计四项', high: 2, mid: 1, low: 1, issues: 4 });
});
