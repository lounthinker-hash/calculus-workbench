import crypto from 'node:crypto';
import fs from 'node:fs';
import { ensureWorkbenchInitialized, getChapter, listChapters } from './storage.js';
import { freshProgress, isReviewDue, localDateKey, problemKey } from './studyProgress.js';
import { findNextSection } from './units.js';
import { childPath, getChapterDir, getUserChapterDir, getUserDir, getWorkbenchDir, normalizeProfileId, writeAtomic } from './workbenchPaths.js';

// ---------- Today overview, spaced review queue & mock exam ----------
const isPractice = (problem) => problem.tier !== 'demo' && Boolean(problem.statement?.trim());

function readProgressSafe(courseRoot, id, profileId = 'owner') {
  try {
    const dir = profileId === 'owner' ? getChapterDir(courseRoot, id) : getUserChapterDir(courseRoot, profileId, id);
    if (!dir || !fs.existsSync(dir)) return freshProgress();
    const file = childPath(dir, 'study_progress.json');
    return fs.existsSync(file) ? freshProgress(JSON.parse(fs.readFileSync(file, 'utf8'))) : freshProgress();
  } catch {
    return freshProgress();
  }
}

function dayDiff(fromKey, toKey) {
  return Math.round((Date.parse(toKey + 'T12:00:00') - Date.parse(fromKey + 'T12:00:00')) / 86400000);
}

export function getStudyOverview(courseRoot, now = new Date(), options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const today = localDateKey(now);
  const chapters = [];
  const due = [];
  let upcoming = 0;
  for (const summary of listChapters(courseRoot, { profileId })) {
    const chapter = getChapter(courseRoot, summary.id, { profileId });
    if (!chapter) continue;
    const progress = readProgressSafe(courseRoot, summary.id, profileId);
    const problems = (chapter.visual?.problems || []).filter(isPractice);
    const sectionValues = Object.values(chapter.sectionProgress || {});
    chapters.push({
      id: chapter.id,
      title: chapter.title,
      unitId: chapter.unitId || null,
      sectionKey: chapter.sectionKey || null,
      kind: chapter.kind || 'section',
      completedAt: chapter.completedAt || null,
      lastOpenedAt: chapter.lastOpenedAt || null,
      updatedAt: chapter.updatedAt,
      resumeNote: chapter.resumeNote || '',
      problemTotal: problems.length,
      problemMastered: problems.filter((p) => p.status === 'mastered').length,
      problemStuck: problems.filter((p) => p.status === 'stuck').length,
      sectionSolid: sectionValues.filter((v) => v === 'solid').length,
      sectionLearning: sectionValues.filter((v) => v === 'learning').length,
      hasPolished: Boolean(chapter.polished && chapter.polished.trim().length > 10),
    });
    for (const problem of problems) {
      const scheduled = progress.reviewSchedule[problemKey(problem)];
      // 不稳 problems from before scheduling existed are due immediately.
      const entry = scheduled || (problem.status === 'stuck' ? { stage: 0, due: today, misses: 1 } : null);
      if (!entry) continue;
      if (isReviewDue(entry, now)) {
        due.push({
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          problem,
          stage: entry.stage,
          due: entry.due,
          overdueDays: Math.max(0, dayDiff(entry.due, today)),
          misses: entry.misses || 1,
        });
      } else {
        upcoming += 1;
      }
    }
  }
  due.sort((a, b) => a.due.localeCompare(b.due) || b.misses - a.misses);
  const opened = chapters.filter((c) => Boolean(c.lastOpenedAt));
  const last =
    (opened.length > 0
      ? opened.slice().sort((a, b) => (b.lastOpenedAt || '').localeCompare(a.lastOpenedAt || ''))
      : chapters.slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')))[0] || null;

  let continueAction = null;
  if (last) {
    if (!last.completedAt) {
      continueAction = {
        mode: 'continue',
        chapterId: last.id,
        title: last.title,
        sectionKey: last.sectionKey,
        resumeNote: last.resumeNote || '',
      };
    } else {
      const next = findNextSection(courseRoot, last.id, { profileId });
      if (next.kind === 'chapter') {
        continueAction = {
          mode: 'next',
          fromTitle: last.title,
          fromSectionKey: last.sectionKey,
          chapterId: next.chapterId,
          unitId: next.unitId,
          sectionKey: next.sectionKey,
          title: next.title,
        };
      } else if (next.kind === 'plan') {
        continueAction = {
          mode: 'next-plan',
          fromTitle: last.title,
          fromSectionKey: last.sectionKey,
          unitId: next.unitId,
          sectionKey: next.sectionKey,
          title: next.title,
          planItem: next.planItem,
        };
      } else {
        continueAction = {
          mode: 'continue',
          chapterId: last.id,
          title: last.title,
          sectionKey: last.sectionKey,
          resumeNote: last.resumeNote || '',
        };
      }
    }
  }

  return { today, chapters, due, upcoming, lastChapterId: last?.id || null, continueAction };
}

export function getExamPool(courseRoot, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const pool = [];
  for (const summary of listChapters(courseRoot, { profileId })) {
    const chapter = getChapter(courseRoot, summary.id, { profileId });
    for (const problem of (chapter?.visual?.problems || []).filter(isPractice)) {
      pool.push({ chapterId: chapter.id, chapterTitle: chapter.title, problem });
    }
  }
  return pool;
}

function examResultsPath(courseRoot, profileId = 'owner') {
  if (profileId === 'owner') {
    return childPath(getWorkbenchDir(courseRoot), 'exam_results.json');
  }
  const userDir = getUserDir(courseRoot, profileId);
  fs.mkdirSync(userDir, { recursive: true });
  return childPath(userDir, 'exam_results.json');
}

export function readExamResults(courseRoot, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  ensureWorkbenchInitialized(courseRoot);
  const file = examResultsPath(courseRoot, profileId);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendExamResult(courseRoot, result, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const valid = result && typeof result === 'object' && Number.isFinite(result.score) &&
    Number.isFinite(result.durationMinutes) && Array.isArray(result.items) &&
    result.items.length > 0 && result.items.length <= 60;
  if (!valid) throw Object.assign(new Error('模拟卷结果格式无效'), { status: 400 });
  const record = {
    id: 'exam_' + crypto.randomUUID(),
    finishedAt: new Date().toISOString(),
    score: Math.max(0, Math.min(100, Math.round(result.score * 10) / 10)),
    durationMinutes: result.durationMinutes,
    usedMinutes: Number(result.usedMinutes) || 0,
    items: result.items.map((item) => ({
      chapterId: String(item.chapterId || ''),
      chapterTitle: String(item.chapterTitle || '').slice(0, 120),
      problemId: String(item.problemId || ''),
      label: String(item.label || '').slice(0, 120),
      points: Number(item.points) || 0,
      earned: Number(item.earned) || 0,
    })),
  };
  const all = readExamResults(courseRoot, { profileId });
  all.unshift(record);
  writeAtomic(examResultsPath(courseRoot, profileId), JSON.stringify(all.slice(0, 100), null, 2));
  return record;
}
