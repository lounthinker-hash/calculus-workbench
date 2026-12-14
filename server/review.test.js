import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifyEngineError } from './engineErrors.js';
import { backupStudyProgress } from './progressBackup.js';
import { applyStudyChange, freshProgress, problemKey, withStudyProgress } from './studyProgress.js';

const problem = { id: 'p1', label: '上手 #1', tier: 'warmup', source: '自编', statement: '求 $\\int x\\,dx$.' };
const visual = {
  sectionTitle: 't',
  sources: [],
  graph: { layers: [], edges: [] },
  problems: [problem],
  pitfalls: [],
};
const day = (s) => new Date(s + 'T09:00:00');

function apply(progress, change, now) {
  return applyStudyChange(progress, withStudyProgress(visual, progress), change, now);
}

test('marking 不稳 schedules a review for tomorrow', () => {
  const progress = freshProgress();
  apply(progress, { type: 'review-problem', problemId: 'p1', statement: problem.statement }, day('2026-12-01'));
  const entry = progress.reviewSchedule[problemKey(problem)];
  assert.equal(entry.stage, 0);
  assert.equal(entry.due, '2026-12-02');
  assert.equal(progress.problemStatus[problemKey(problem)], 'stuck');
});

test('correct answers walk 1 → 3 → 7 days, then the problem graduates to mastered', () => {
  const progress = freshProgress();
  const key = problemKey(problem);
  apply(progress, { type: 'review-problem', problemId: 'p1', statement: problem.statement }, day('2026-12-01'));
  apply(progress, { type: 'review-result', problemId: 'p1', statement: problem.statement, correct: true }, day('2026-12-02'));
  assert.equal(progress.reviewSchedule[key].due, '2026-12-05');
  apply(progress, { type: 'review-result', problemId: 'p1', statement: problem.statement, correct: true }, day('2026-12-05'));
  assert.equal(progress.reviewSchedule[key].due, '2026-12-12');
  apply(progress, { type: 'review-result', problemId: 'p1', statement: problem.statement, correct: true }, day('2026-12-12'));
  assert.equal(progress.reviewSchedule[key], undefined);
  assert.equal(progress.problemStatus[key], 'mastered');
});

test('a wrong answer resets the problem to day 1', () => {
  const progress = freshProgress();
  const key = problemKey(problem);
  apply(progress, { type: 'review-problem', problemId: 'p1', statement: problem.statement }, day('2026-12-01'));
  apply(progress, { type: 'review-result', problemId: 'p1', statement: problem.statement, correct: true }, day('2026-12-02'));
  apply(progress, { type: 'review-result', problemId: 'p1', statement: problem.statement, correct: false }, day('2026-12-05'));
  assert.equal(progress.reviewSchedule[key].stage, 0);
  assert.equal(progress.reviewSchedule[key].due, '2026-12-06');
  assert.equal(progress.problemStatus[key], 'stuck');
});

test('legacy 不稳 problems without a schedule can still be reviewed', () => {
  const progress = freshProgress({ problemStatus: { [problemKey(problem)]: 'stuck' } });
  apply(progress, { type: 'review-result', problemId: 'p1', statement: problem.statement, correct: true }, day('2026-12-01'));
  assert.equal(progress.reviewSchedule[problemKey(problem)].due, '2026-12-04');
});

test('marking mastered by hand clears the schedule', () => {
  const progress = freshProgress();
  apply(progress, { type: 'review-problem', problemId: 'p1', statement: problem.statement }, day('2026-12-01'));
  apply(progress, { type: 'problem-status', problemId: 'p1', statement: problem.statement, status: 'mastered' }, day('2026-12-01'));
  assert.deepEqual(progress.reviewSchedule, {});
});

test('daily backup copies study records once per day and prunes old days', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-backup-'));
  const course = path.join(root, 'course');
  const chapter = path.join(course, 'workbench', 'chapters', 'ch_a');
  fs.mkdirSync(chapter, { recursive: true });
  fs.writeFileSync(path.join(chapter, 'study_progress.json'), '{"problemStatus":{}}');
  fs.writeFileSync(path.join(chapter, 'meta.json'), '{"id":"ch_a"}');
  fs.writeFileSync(path.join(chapter, 'polished.md'), 'not backed up');
  const backups = path.join(root, 'backups');
  try {
    const first = backupStudyProgress(course, backups, { now: day('2026-12-01'), keep: 2 });
    assert.equal(first.copied, 2);
    assert.ok(fs.existsSync(path.join(backups, '2026-12-01', 'ch_a', 'study_progress.json')));
    assert.ok(!fs.existsSync(path.join(backups, '2026-12-01', 'ch_a', 'polished.md')));
    assert.equal(backupStudyProgress(course, backups, { now: day('2026-12-01') }).skipped, true);
    backupStudyProgress(course, backups, { now: day('2026-12-02'), keep: 2 });
    backupStudyProgress(course, backups, { now: day('2026-12-03'), keep: 2 });
    assert.deepEqual(fs.readdirSync(backups).sort(), ['2026-12-02', '2026-12-03']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('engine errors are classified into actionable reasons', () => {
  assert.equal(classifyEngineError('429 Too Many Requests: quota exceeded').errorKind, 'quota');
  assert.equal(classifyEngineError('request timed out after 600s').errorKind, 'timeout');
  assert.equal(classifyEngineError('API 请求意外中断').errorKind, 'crash');
  assert.equal(classifyEngineError('启动 Codex 失败: spawn codex ENOENT').errorKind, 'missing');
  assert.equal(classifyEngineError('something odd').errorKind, 'unknown');
});
