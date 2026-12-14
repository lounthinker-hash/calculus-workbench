import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { backupStudyProgress } from './progressBackup.js';
import { createChapter, getChapter, updateChapter } from './storage.js';
import { getStudyOverview } from './studyOverview.js';
import {
  compareSectionKey,
  ensureSectionChapter,
  findNextSection,
  getLearningPath,
  migrateChapters,
  parseSectionKey,
  readUnits,
  writeUnits,
} from './units.js';

function temporaryCourse(t) {
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'study-workbench-units-'));
  t.after(() => {
    const resolved = fs.realpathSync.native(root);
    assert.equal(path.dirname(resolved), parent);
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  return root;
}

test('parseSectionKey handles common section title formats and ignores non-section numbers', () => {
  assert.equal(parseSectionKey('§4.3 分部积分法'), '4.3');
  assert.equal(parseSectionKey('§ 4.2-a 换元积分法（上）'), '4.2-a');
  assert.equal(parseSectionKey('4.3 分部积分法'), '4.3');
  assert.equal(parseSectionKey('4.10 综合练习'), '4.10');
  assert.equal(parseSectionKey('第4.4节 有理函数的积分'), '4.4');
  assert.equal(parseSectionKey('第 1.10 节 闭区间上连续函数的性质'), '1.10');
  assert.equal(parseSectionKey('第 5 页｜从三角恒等式选换元'), null);
  assert.equal(parseSectionKey('期末复习 复习规划'), null);
  assert.equal(parseSectionKey(''), null);
});

test('compareSectionKey sorts numerically including 4.10 and split suffixes', () => {
  const keys = ['4.10', '4.2-b', '4.9', '4.2-a', '4.2', '4.3', null, '1.10', '1.2'];
  const sorted = keys.slice().sort(compareSectionKey);
  assert.deepEqual(sorted, ['1.2', '1.10', '4.2', '4.2-a', '4.2-b', '4.3', '4.9', '4.10', null]);
});

test('units.json seeds from defaults when missing, preserves user edits, and is backed up', (t) => {
  const root = temporaryCourse(t);
  const seeded = readUnits(root);
  assert.equal(seeded.length, 7);
  assert.equal(seeded[3].id, 'unit_4');

  // Remove chapter 7 to simulate user customization.
  const custom = seeded.slice(0, 6);
  writeUnits(root, custom);
  const reread = readUnits(root);
  assert.equal(reread.length, 6);
  assert.equal(reread.some((u) => u.id === 'unit_7'), false);

  const backupRoot = path.join(root, '_backups');
  const res = backupStudyProgress(root, backupRoot, { force: true });
  assert.equal(res.skipped, false);
  assert.ok(fs.existsSync(path.join(res.dir, 'units.json')));
});

test('migrateChapters assigns sectionKey/unitId idempotently and places unmatched into unassigned', (t) => {
  const root = temporaryCourse(t);
  const ch43 = createChapter(root, { title: '§4.3 分部积分法', subtitle: '同济 P204' });
  const chMisc = createChapter(root, { title: '第 5 页｜从三角恒等式选换元' });
  const originalUpdatedAt = ch43.updatedAt;

  const first = migrateChapters(root);
  assert.equal(first.migrated, 1);
  const afterFirst = getChapter(root, ch43.id);
  assert.equal(afterFirst.sectionKey, '4.3');
  assert.equal(afterFirst.unitId, 'unit_4');
  assert.equal(afterFirst.updatedAt, originalUpdatedAt);

  const miscAfter = getChapter(root, chMisc.id);
  assert.equal(miscAfter.sectionKey, null);
  assert.equal(miscAfter.unitId, null);

  // Running migration a second time is a no-op.
  const second = migrateChapters(root);
  assert.equal(second.migrated, 0);

  const pathData = getLearningPath(root);
  const unit4 = pathData.units.find((u) => u.id === 'unit_4');
  const keys = unit4.sections.map((s) => s.sectionKey);
  assert.deepEqual(keys, ['4.1', '4.2', '4.3', '4.4']);
  assert.equal(unit4.plannedCount, 4);
  assert.equal(unit4.sections[2].type, 'chapter');
  assert.equal(unit4.sections[2].chapterId, ch43.id);
  assert.equal(unit4.sections[3].type, 'plan');
  assert.ok(pathData.unassigned.some((u) => u.chapterId === chMisc.id));
});

test('findNextSection covers in-unit plan/chapter, cross-unit, last section, and unassigned', (t) => {
  const root = temporaryCourse(t);
  const c43 = ensureSectionChapter(root, 'unit_4', '4.3').chapter;
  // Calling ensureSectionChapter again is idempotent.
  const c43Again = ensureSectionChapter(root, 'unit_4', '4.3');
  assert.equal(c43Again.created, false);
  assert.equal(c43Again.chapter.id, c43.id);

  // Next is uncreated plan item 4.4.
  const nextPlan = findNextSection(root, c43.id);
  assert.equal(nextPlan.kind, 'plan');
  assert.equal(nextPlan.unitId, 'unit_4');
  assert.equal(nextPlan.planItem.key, '4.4');
  assert.equal(nextPlan.isLastInUnit, false);

  // Create 4.4 -> next becomes existing chapter.
  const c44 = ensureSectionChapter(root, 'unit_4', '4.4').chapter;
  const nextCreated = findNextSection(root, c43.id);
  assert.equal(nextCreated.kind, 'chapter');
  assert.equal(nextCreated.chapterId, c44.id);

  // Last required section (4.4) skips the created elective 4.5 and crosses into unit 5.
  const c45 = ensureSectionChapter(root, 'unit_4', '4.5').chapter;
  updateChapter(root, c45.id, { polished: '选读', completedAt: '2026-12-01T00:00:00.000Z' });
  const unit4 = getLearningPath(root).units.find((u) => u.id === 'unit_4');
  assert.ok(unit4.sections.some((s) => s.chapterId === c45.id && s.elective));
  assert.deepEqual([unit4.plannedCount, unit4.completedCount, unit4.generatedCount], [4, 0, 0]);
  assert.equal(findNextSection(root, c45.id).planItem.key, '5.1');
  const cross = findNextSection(root, c44.id);
  assert.equal(cross.kind, 'plan');
  assert.equal(cross.unitId, 'unit_5');
  assert.equal(cross.planItem.key, '5.1');
  assert.equal(cross.isLastInUnit, true);
  assert.equal(cross.crossesUnit, true);

  const c78 = ensureSectionChapter(root, 'unit_7', '7.8').chapter;
  assert.equal(findNextSection(root, c78.id).planItem.key, '7.9');

  // The final section (7.10) returns end.
  const c710 = ensureSectionChapter(root, 'unit_7', '7.10').chapter;
  const end = findNextSection(root, c710.id);
  assert.equal(end.kind, 'end');
  assert.equal(end.isLastInUnit, true);

  // Unassigned returns none.
  const misc = createChapter(root, { title: '自由笔记' });
  assert.equal(findNextSection(root, misc.id).kind, 'none');
});

test('studyOverview continueAction uses lastOpenedAt and recommends next section when completed', (t) => {
  const root = temporaryCourse(t);
  const c43 = ensureSectionChapter(root, 'unit_4', '4.3').chapter;
  updateChapter(root, c43.id, { lastOpenedAt: '2026-12-01T10:00:00.000Z', touchUpdatedAt: false });

  const beforeComplete = getStudyOverview(root);
  assert.equal(beforeComplete.continueAction.mode, 'continue');
  assert.equal(beforeComplete.continueAction.chapterId, c43.id);

  updateChapter(root, c43.id, { completedAt: '2026-12-01T11:00:00.000Z' });
  const afterComplete = getStudyOverview(root);
  assert.equal(afterComplete.continueAction.mode, 'next-plan');
  assert.equal(afterComplete.continueAction.unitId, 'unit_4');
  assert.equal(afterComplete.continueAction.sectionKey, '4.4');
});
