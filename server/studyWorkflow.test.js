import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { importBlueprint, previewBlueprint } from './blueprintImport.js';
import { parseLocalTranscriptMarkdown } from './localTranscripts.js';
import {
  createChapter,
  getBaseVisual,
  getChapter,
  readHistorySnapshot,
  stripBlueprintVisualBlock,
  updateChapter,
  updateStudyProgress,
} from './storage.js';
import { getStudyOverview } from './studyOverview.js';
import { getWorkbenchDir } from './workbenchPaths.js';

const document = String.raw`# 单小节
## 1. 本节定位与五类资料坐标
| 资料 | 对应位置 |
| --- | --- |
| 同济课本 | 例 1 |
| 配套课件 | 第 2 张 |
| 配套作业 | 作业 01 |
| 期末真题 | 第 4 题 |
| 辅助讲义 | 第 5 页 |

## 2. 核心知识骨架与严格条件
### 复合角
若 $k\ne0$，用 $u=kx$。

## 3. 示范例题骨架
### 例 1
**题源** 自编。求

$$
\int \cos 2x\,dx.
$$

**触发特征** 内层系数为 2。

## 4. 独立练习与隔天混练题单
### 当堂独立
1. 求下列不定积分。题源为自编。

   $$
   \int\sin(3x)\,dx.
   $$

### 隔天混练
1. 求下列不定积分。题源为作业 01 改编。

   $$
   \int\cos(4x)\,dx.
   $$

## 5. 本节易错清单与当场自查动作
| 易错点 | 自查动作 | 记录 |
| --- | --- | --- |
| 漏系数 | 求导与原式对照 | 上一道题曾出错 |
`;

function temporaryCourse(t) {
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'study-workbench-test-'));
  t.after(() => {
    const resolved = fs.realpathSync.native(root);
    assert.equal(path.dirname(resolved), parent);
    assert.ok(path.basename(resolved).startsWith('study-workbench-test-'));
    fs.rmSync(resolved, { recursive: true });
  });
  return root;
}

test('five-block import retains full Markdown, table rows, practice tiers and self-checks', (t) => {
  const root = temporaryCourse(t);
  const input = '\uFEFF' + document.replace(/\n/g, '\r\n');
  const preview = previewBlueprint(input);
  assert.equal(preview.title, '单小节');
  assert.deepEqual(preview.visual.sources.map((s) => s.category), ['课本', '课件', '作业', '期末真题', '讲义资料']);
  assert.deepEqual(preview.visual.problems.map((p) => p.tier), ['demo', 'independent', 'spaced']);
  const practice = preview.visual.problems[1];
  assert.equal(practice.source, '自编');
  assert.match(practice.statement, /\\sin\(3x\)/);
  assert.doesNotMatch(practice.statement, /题源/);
  assert.equal(practice.keySteps, undefined);
  assert.equal(preview.visual.pitfalls.length, 1);
  const saved = importBlueprint(root, { markdown: input, mode: 'new-chapter' });
  assert.equal(getChapter(root, saved.id).blueprint, input);
  assert.equal(getChapter(root, saved.id).visual.pitfalls[0].checkAction, '求导与原式对照');
  assert.throws(() => importBlueprint(root, {
    chapterId: saved.id, mode: 'replace', markdown: document + '\n' + '~~~workbench-blueprint\n[]\n~~~\n',
  }), /JSON/);
  assert.equal(getChapter(root, saved.id).blueprint, input);

  const another = document.replace('单小节', '第二小节').replace('漏系数', '漏负号').replace('sin(3x)', 'sin(5x)');
  const appended = importBlueprint(root, { chapterId: saved.id, mode: 'append', markdown: another });
  assert.ok(appended.blueprint.startsWith(input));
  assert.equal(appended.visual.problems.filter((p) => p.tier === 'independent').length, 2);
  assert.equal(appended.visual.pitfalls.length, 2);
  assert.equal(readHistorySnapshot(root, saved.id, appended.history[0]), input);
});

test('one review request commits both changes, remains idempotent, and survives replacing the graph', (t) => {
  const root = temporaryCourse(t);
  const { visual } = previewBlueprint(document);
  const exercise = visual.problems.find((p) => p.tier === 'independent');
  visual.pitfalls[0].checked = true;
  visual.problems.find((p) => p.tier === 'spaced').status = 'mastered';
  const chapter = createChapter(root, { title: '旧章节', blueprint: document, visual });
  const change = { type: 'review-problem', problemId: exercise.id, statement: exercise.statement };
  updateStudyProgress(root, chapter.id, change);
  updateStudyProgress(root, chapter.id, change);
  const stored = getChapter(root, chapter.id);
  assert.equal(stored.visual.problems.find((p) => p.id === exercise.id).status, 'stuck');
  assert.equal(stored.visual.pitfalls.filter((p) => p.id.startsWith('review_')).length, 1);
  assert.equal(getBaseVisual(root, chapter.id).problems.find((p) => p.id === exercise.id).status, 'todo');
  const regenerated = previewBlueprint(document).visual;
  updateChapter(root, chapter.id, { visual: regenerated });
  const after = getChapter(root, chapter.id);
  assert.equal(after.visual.problems.find((p) => p.id === exercise.id).status, 'stuck');
  assert.equal(after.visual.problems.find((p) => p.tier === 'spaced').status, 'mastered');
  assert.equal(after.visual.pitfalls.find((p) => p.title === '漏系数').checked, true);
  assert.equal(after.visual.pitfalls.filter((p) => p.id.startsWith('review_')).length, 1);
  assert.throws(() => updateStudyProgress(root, chapter.id, { ...change, statement: '另一道题' }), /题面已更新/);
});

test('local chat import ignores ordinary third-level headings inside a reply', (t) => {
  const root = temporaryCourse(t);
  const file = path.join(root, '对话.md');
  fs.writeFileSync(file, '# 导出的对话\n\n### 07:00:00 · 用户\n\n讲题。\n\n' +
    '### 07:00:01 · Atri（进度）\n\n正在准备\n\n### 07:00:02 · Atri\n\n### 解题条件\n\n先看分母。');
  const parsed = parseLocalTranscriptMarkdown(file);
  assert.deepEqual(parsed.turns.map((entry) => entry.role), ['user', 'assistant']);
  assert.match(parsed.turns[1].text, /### 解题条件/);
});

test('BOM/CRLF dedup, mid-file BOM strip, tilde fence strip, and snapshot visual sync', (t) => {
  const root = temporaryCourse(t);
  const bomCrlf = '\uFEFF' + document.replace(/\n/g, '\r\n');
  const saved = importBlueprint(root, { markdown: bomCrlf, mode: 'new-chapter' });
  const deduped = importBlueprint(root, { chapterId: saved.id, mode: 'append', markdown: document });
  assert.equal(deduped.blueprint, bomCrlf);
  assert.equal(deduped.history.length, 0);

  const secondBom = '\uFEFF' + document
    .replace('单小节', '第二小节')
    .replace('漏系数', '漏负号')
    .replace('sin(3x)', 'sin(5x)');
  const appended = importBlueprint(root, { chapterId: saved.id, mode: 'append', markdown: secondBom });
  assert.ok(appended.blueprint.startsWith(bomCrlf));
  assert.equal(appended.blueprint.indexOf('\uFEFF', 1), -1);
  assert.equal(appended.visual.problems.filter((p) => p.tier === 'independent').length, 2);

  const tildeDoc = '\uFEFF# 标题\n\n~~~workbench-blueprint\n{"sectionTitle":"x"}\n~~~\n正文';
  assert.equal(stripBlueprintVisualBlock(tildeDoc), '# 标题\n\n\n正文');

  const snap = readHistorySnapshot(root, saved.id, appended.history[0]);
  const restored = updateChapter(root, saved.id, { blueprint: snap, snapshot: true, syncVisual: true });
  assert.equal(restored.visual.problems.filter((p) => p.tier === 'independent').length, 1);
  assert.equal(restored.visual.pitfalls.length, 1);
});

test('study progress survives tier normalization and re-adding deleted pitfalls', (t) => {
  const root = temporaryCourse(t);
  const { visual } = previewBlueprint(document);
  const chapter = createChapter(root, { title: '状态回归', blueprint: document, visual });
  const indep = chapter.visual.problems.find((p) => p.tier === 'independent');
  const spaced = chapter.visual.problems.find((p) => p.tier === 'spaced');
  updateStudyProgress(root, chapter.id, { type: 'review-problem', problemId: indep.id, statement: indep.statement });
  updateStudyProgress(root, chapter.id, {
    type: 'problem-status', problemId: spaced.id, statement: spaced.statement, status: 'mastered',
  });

  const rebuilt = {
    ...previewBlueprint(document).visual,
    problems: previewBlueprint(document).visual.problems.map((p) => ({
      ...p,
      id: 'ai_' + p.id,
      tier: p.tier === 'independent' ? 'warmup' : p.tier === 'spaced' ? 'challenge' : p.tier,
    })),
  };
  updateChapter(root, chapter.id, { visual: rebuilt });
  const afterRebuild = getChapter(root, chapter.id);
  const warmup = afterRebuild.visual.problems.find((p) => p.tier === 'warmup');
  const challenge = afterRebuild.visual.problems.find((p) => p.tier === 'challenge');
  assert.equal(warmup.status, 'stuck');
  assert.equal(challenge.status, 'mastered');

  // Re-triggering review after tier change must remain idempotent.
  updateStudyProgress(root, chapter.id, { type: 'review-problem', problemId: warmup.id, statement: warmup.statement });
  assert.equal(getChapter(root, chapter.id).visual.pitfalls.filter((p) => p.id.startsWith('review_')).length, 1);

  // Deleting and re-adding the same pitfall must unhide it without creating duplicates.
  const builtInPit = afterRebuild.visual.pitfalls.find((p) => p.title === '漏系数');
  updateStudyProgress(root, chapter.id, { type: 'delete-pitfall', pitfallId: builtInPit.id });
  assert.equal(getChapter(root, chapter.id).visual.pitfalls.some((p) => p.title === '漏系数'), false);
  updateStudyProgress(root, chapter.id, {
    type: 'add-pitfall', title: builtInPit.title, checkAction: builtInPit.checkAction, category: 'mistake',
  });
  const afterReAdd = getChapter(root, chapter.id);
  assert.equal(afterReAdd.visual.pitfalls.filter((p) => p.title === '漏系数').length, 1);
});

test('local path boundaries block escaping attachments and read-only course/Atri roots', (t) => {
  const root = temporaryCourse(t);
  const noteDir = path.join(root, 'notes');
  fs.mkdirSync(noteDir, { recursive: true });
  fs.writeFileSync(path.join(noteDir, 'a.md'), '# ok');

  const okChapter = createChapter(root, { title: '边界测试', attachments: ['notes/a.md'] });
  assert.deepEqual(okChapter.attachments, ['notes/a.md']);
  assert.throws(() => updateChapter(root, okChapter.id, { attachments: ['../outside.md'] }), /超出课程资料目录/);
  assert.throws(() => updateChapter(root, okChapter.id, { attachments: ['workbench/chapters/x'] }), /工作台内部目录/);
  assert.throws(() => updateChapter(root, okChapter.id, { attachments: [path.join(root, 'notes', 'a.md')] }), /相对路径/);

  assert.throws(() => getWorkbenchDir(process.cwd()), /只读/);
});

test('embedded JSON enriches Markdown problems without external lesson files', () => {
  const basePreview = previewBlueprint(document);
  const enrichedVisual = {
    ...basePreview.visual,
    problems: basePreview.visual.problems.map((p) =>
      p.tier === 'independent' ? { ...p, hint: '先设 u=3x', sectionHint: '复合角' } : p
    ),
  };
  const withEmbedded = document + '\n```workbench-blueprint\n' + JSON.stringify(enrichedVisual) + '\n```\n';
  const enriched = previewBlueprint(withEmbedded);
  const enrichedIndep = enriched.visual.problems.find((p) => p.tier === 'independent');
  assert.equal(enrichedIndep.hint, '先设 u=3x');
  assert.equal(enrichedIndep.sectionHint, '复合角');

  const preview = previewBlueprint(withEmbedded, '测试大纲');
  assert.deepEqual(preview.visual.sources.map(s => s.category), ['课本', '课件', '作业', '期末真题', '讲义资料']);
  assert.ok(preview.visual.problems.some(p => p.tier === 'independent'));
});

test('problem status, review schedule, and review pitfalls survive statement and tier edits without leaking across full rewrites', (t) => {
  const root = temporaryCourse(t);
  const initialVisual = {
    sectionTitle: '解耦测试',
    sources: [{ category: '课本', ref: '§4.1' }],
    graph: { layers: [], edges: [] },
    problems: [
      { id: 'p1', label: '进阶 #1', tier: 'challenge', source: '自拟', statement: '求 $\\int \\tan^2 x\\,dx$', status: 'todo' },
      { id: 'p2', label: '上手 #1', tier: 'warmup', source: '自拟', statement: '求 $\\int \\cos 2x\\,dx$', status: 'todo' },
    ],
    pitfalls: [],
  };
  const chapter = createChapter(root, { title: '§4.1 测试', blueprint: '# 初始骨架', visual: initialVisual });

  updateStudyProgress(root, chapter.id, { type: 'review-problem', problemId: 'p1', statement: '求 $\\int \\tan^2 x\\,dx$' });
  updateStudyProgress(root, chapter.id, { type: 'problem-status', problemId: 'p2', statement: '求 $\\int \\cos 2x\\,dx$', status: 'mastered' });

  // Advance p1 to stage 1 (3-day interval) so we verify stage & due survive statement + tier + label edits.
  const tomorrow = new Date(Date.now() + 2 * 86400000);
  const overviewDue = getStudyOverview(root, tomorrow);
  assert.equal(overviewDue.due.length, 1);
  updateStudyProgress(root, chapter.id, { type: 'review-result', problemId: 'p1', statement: '求 $\\int \\tan^2 x\\,dx$', correct: true });

  // Simulate verification editing p1's statement, tier (challenge -> warmup), and label, and tweaking p2's statement.
  const verifiedVisual = {
    ...initialVisual,
    problems: [
      {
        id: 'p1',
        label: '上手 #2',
        tier: 'warmup',
        source: '自拟',
        statement: '在 $(-\\frac{\\pi}{2},\\frac{\\pi}{2})$ 上求 $\\int \\tan^2 x\\,\\mathrm{d}x$。',
        status: 'todo',
      },
      {
        id: 'p2',
        label: '上手 #1',
        tier: 'warmup',
        source: '自拟',
        statement: '求不定积分 $\\int \\cos 2x\\,\\mathrm{d}x$。',
        status: 'todo',
      },
    ],
  };
  const afterVerify = updateChapter(root, chapter.id, { visual: verifiedVisual });
  assert.equal(afterVerify.visual.problems.find((p) => p.id === 'p1').status, 'stuck');
  assert.equal(afterVerify.visual.problems.find((p) => p.id === 'p2').status, 'mastered');
  assert.equal(afterVerify.visual.pitfalls.filter((p) => p.id.startsWith('review_')).length, 1);
  assert.equal(afterVerify.visual.pitfalls[0].title, '上手 #2：不稳待复盘');

  // Verify the 3-day review schedule stayed attached to the edited p1.
  const fourDaysOut = new Date(Date.now() + 4 * 86400000);
  const overviewAfterEdit = getStudyOverview(root, fourDaysOut);
  assert.equal(overviewAfterEdit.due.length, 1);
  assert.equal(overviewAfterEdit.due[0].problem.id, 'p1');
  assert.equal(overviewAfterEdit.due[0].stage, 1);

  // Full force regeneration with brand-new blueprint and completely unrelated p1/p2 must NOT inherit old mastery.
  const unrelatedVisual = {
    ...initialVisual,
    problems: [
      { id: 'p1', label: '上手 #1', tier: 'warmup', source: '自拟', statement: '判别奇偶性：$F(x)=x^3+1$', status: 'todo' },
      { id: 'p2', label: '进阶 #1', tier: 'challenge', source: '自拟', statement: '求 $\\int x e^x\\,\\mathrm{d}x$', status: 'todo' },
    ],
  };
  const afterForceRegen = updateChapter(root, chapter.id, { blueprint: '# 全新重做骨架', visual: unrelatedVisual });
  assert.equal(afterForceRegen.visual.problems.find((p) => p.id === 'p1').status, 'todo');
  assert.equal(afterForceRegen.visual.problems.find((p) => p.id === 'p2').status, 'todo');
});
