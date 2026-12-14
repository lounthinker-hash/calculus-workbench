import crypto from 'node:crypto';
import { contentKey } from '../src/utils/blueprintDocument.ts';

const statusValues = ['todo', 'stuck', 'mastered', 'skipped'];
const masteryValues = ['solid', 'watch', 'new'];
const pitfallCategories = ['mistake', 'memorize', 'derived'];

const canonicalTier = (tier) => (tier === 'independent' ? 'warmup' : tier === 'spaced' ? 'challenge' : tier);
const nodeKey = (node) => 'n_' + contentKey(node.title + '\n' + (node.formula || ''));
const pitfallKey = (pitfall) => 'pit_' + contentKey(pitfall.title + '\n' + pitfall.checkAction);
const legacyProblemKey = (problem) => 'p_' + contentKey(problem.tier + '\n' + problem.statement);
export const problemKey = (problem) => 'p_' + contentKey(canonicalTier(problem.tier) + '\n' + problem.statement);

export function freshProgress(value) {
  return {
    problemStatus: value?.problemStatus || {},
    nodeMastery: value?.nodeMastery || {},
    pitfallChecked: value?.pitfallChecked || {},
    hiddenPitfalls: value?.hiddenPitfalls || {},
    personalPitfalls: Array.isArray(value?.personalPitfalls) ? value.personalPitfalls : [],
    reviewSchedule: value?.reviewSchedule && typeof value.reviewSchedule === 'object' ? value.reviewSchedule : {},
  };
}

// ---------- Spaced review (1 / 3 / 7 days) ----------
export const REVIEW_INTERVALS = [1, 3, 7];

export function localDateKey(date = new Date()) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysKey(date, days) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

export function isReviewDue(entry, now = new Date()) {
  return Boolean(entry && typeof entry.due === 'string' && entry.due <= localDateKey(now));
}

function scheduleReview(progress, problem, now) {
  const key = problemKey(problem);
  progress.reviewSchedule[key] = {
    stage: 0,
    due: addDaysKey(now, REVIEW_INTERVALS[0]),
    label: problem.label,
    misses: (progress.reviewSchedule[key]?.misses || 0) + 1,
    lastReviewedAt: progress.reviewSchedule[key]?.lastReviewedAt || null,
  };
}

function setReviewPitfallChecked(progress, problem, checked) {
  for (const id of ['review_' + problemKey(problem), 'review_' + legacyProblemKey(problem)]) {
    const entry = progress.personalPitfalls.find((item) => item.id === id);
    if (entry) progress.pitfallChecked[pitfallKey(entry)] = checked;
  }
}

export function migrateLegacyProgress(value, visual) {
  const progress = freshProgress(value);
  if (!visual) return progress;
  for (const problem of visual.problems) {
    if (problem.status && problem.status !== 'todo') {
      progress.problemStatus[problemKey(problem)] ??= problem.status;
    }
  }
  for (const layer of visual.graph.layers) {
    for (const node of layer.nodes) {
      if (node.mastery && node.mastery !== 'new') progress.nodeMastery[nodeKey(node)] ??= node.mastery;
    }
  }
  for (const pitfall of visual.pitfalls) {
    const key = pitfallKey(pitfall);
    if (pitfall.checked) progress.pitfallChecked[key] ??= true;
    // Earlier versions saved manually added items in visual.json using a timestamp and suffix.
    if (/^pit_[a-z0-9]+_[a-z0-9]{4}$/.test(pitfall.id) && pitfall.category &&
      !progress.hiddenPitfalls[key] && !progress.personalPitfalls.some((item) => item.id === pitfall.id)) {
      progress.personalPitfalls.push(pitfall);
    }
  }
  return progress;
}

const normalizeStatement = (value) => String(value || '').normalize('NFC').replace(/\s+/gu, ' ').trim();

function moveProblemKeyState(progress, oldProb, nextProb, oldKey, newKey) {
  if (!oldKey || !newKey || oldKey === newKey) return;
  if (oldKey in progress.problemStatus) {
    if (!(newKey in progress.problemStatus)) {
      progress.problemStatus[newKey] = progress.problemStatus[oldKey];
    }
    delete progress.problemStatus[oldKey];
  }
  if (progress.reviewSchedule && oldKey in progress.reviewSchedule) {
    if (!(newKey in progress.reviewSchedule)) {
      const prev = progress.reviewSchedule[oldKey];
      progress.reviewSchedule[newKey] = {
        ...prev,
        label: nextProb.label || prev.label,
      };
    }
    delete progress.reviewSchedule[oldKey];
  }
  const oldReviewId = 'review_' + oldKey;
  const newReviewId = 'review_' + newKey;
  const reviewIdx = progress.personalPitfalls.findIndex((entry) => entry.id === oldReviewId);
  if (reviewIdx !== -1) {
    if (progress.personalPitfalls.some((entry, i) => i !== reviewIdx && entry.id === newReviewId)) {
      progress.personalPitfalls.splice(reviewIdx, 1);
    } else {
      const pit = progress.personalPitfalls[reviewIdx];
      const oldPitKey = pitfallKey(pit);
      pit.id = newReviewId;
      if (oldProb?.label && nextProb?.label && pit.title === oldProb.label + '：不稳待复盘') {
        pit.title = nextProb.label + '：不稳待复盘';
      }
      const newPitKey = pitfallKey(pit);
      if (newPitKey !== oldPitKey) {
        if (oldPitKey in progress.pitfallChecked) {
          progress.pitfallChecked[newPitKey] ??= progress.pitfallChecked[oldPitKey];
          delete progress.pitfallChecked[oldPitKey];
        }
        if (oldPitKey in progress.hiddenPitfalls) {
          progress.hiddenPitfalls[newPitKey] ??= progress.hiddenPitfalls[oldPitKey];
          delete progress.hiddenPitfalls[oldPitKey];
        }
      }
    }
  }
}

/**
 * Reconcile learner progress when a chapter's visual problem sheet is updated (e.g. verification
 * fixes a statement typo, adjusts a condition, or moves a problem between warmup and challenge),
 * without transferring mastery onto completely unrelated problems after a full force regeneration.
 */
export function reconcileVisualProgress(value, oldVisual, nextVisual, options = {}) {
  const progress = migrateLegacyProgress(value, oldVisual);
  if (!oldVisual?.problems?.length || !nextVisual?.problems?.length) return progress;

  const nextKeys = new Set(nextVisual.problems.map((p) => problemKey(p)));
  const oldById = new Map(oldVisual.problems.map((p) => [p.id, p]));
  const oldStatements = new Map();
  for (const p of oldVisual.problems) {
    const norm = normalizeStatement(p.statement);
    if (!norm) continue;
    oldStatements.set(norm, oldStatements.has(norm) ? null : p);
  }
  const sharesProblemSheet = nextVisual.problems.some((p) => {
    const norm = normalizeStatement(p.statement);
    return Boolean(norm && oldStatements.has(norm));
  });
  const allowIdMatch = Boolean(options.preserveByProblemId || sharesProblemSheet);

  for (const nextProb of nextVisual.problems) {
    let oldProb = allowIdMatch ? oldById.get(nextProb.id) : null;
    if (!oldProb) {
      oldProb = oldStatements.get(normalizeStatement(nextProb.statement)) || null;
    }
    if (!oldProb) continue;
    const newKey = problemKey(nextProb);
    const oldKeys = [...new Set([problemKey(oldProb), legacyProblemKey(oldProb)])].filter(
      (k) => k !== newKey && !nextKeys.has(k)
    );
    for (const oldKey of oldKeys) {
      moveProblemKeyState(progress, oldProb, nextProb, oldKey, newKey);
    }
  }
  return progress;
}

export function withStudyProgress(visual, progress) {
  if (!visual) return null;
  const personalIds = new Set(progress.personalPitfalls.map((entry) => entry.id));
  const personalKeys = new Set(progress.personalPitfalls.map((entry) => pitfallKey(entry)));
  return {
    ...visual,
    graph: {
      ...visual.graph,
      layers: visual.graph.layers.map((layer) => ({
        ...layer,
        nodes: layer.nodes.map((node) => ({
          ...node, mastery: progress.nodeMastery[nodeKey(node)] ?? node.mastery,
        })),
      })),
    },
    problems: visual.problems.map((problem) => ({
      ...problem,
      status: progress.problemStatus[problemKey(problem)] ??
        progress.problemStatus[legacyProblemKey(problem)] ??
        problem.status,
    })),
    pitfalls: [
      ...progress.personalPitfalls,
      ...visual.pitfalls.filter((entry) => !personalIds.has(entry.id) && !personalKeys.has(pitfallKey(entry))),
    ]
      .filter((entry) => !progress.hiddenPitfalls[pitfallKey(entry)])
      .map((entry) => ({ ...entry, checked: progress.pitfallChecked[pitfallKey(entry)] ?? entry.checked })),
  };
}

function requireChange(condition, error, status = 400) {
  if (!condition) throw Object.assign(new Error(error), { status });
}

function recordReview(progress, problem) {
  const key = problemKey(problem);
  const legacyKey = legacyProblemKey(problem);
  const id = 'review_' + key;
  const legacyId = 'review_' + legacyKey;
  const existing = progress.personalPitfalls.find((entry) => entry.id === id || entry.id === legacyId);
  const review = existing || {
    id,
    title: problem.label + '：不稳待复盘',
    symptom: '',
    checkAction: problem.checkAction?.trim() || '遮住提示重写第一步，算完后核对原题条件和结果。',
    category: 'mistake',
    checked: false,
  };
  if (!existing) progress.personalPitfalls.unshift(review);
  progress.pitfallChecked[pitfallKey(review)] = false;
  delete progress.hiddenPitfalls[pitfallKey(review)];
}

export function applyStudyChange(progress, visual, change, now = new Date()) {
  progress.reviewSchedule ??= {};
  requireChange(change && typeof change === 'object', '缺少学习状态操作');
  switch (change.type) {
    case 'problem-status':
    case 'review-problem': {
      const problem = visual.problems.find((item) => item.id === change.problemId);
      requireChange(problem && problem.statement === change.statement, '题面已更新，请刷新后核对本题。', 409);
      const status = change.type === 'review-problem' ? 'stuck' : change.status;
      requireChange(statusValues.includes(status), '题目状态无效');
      const key = problemKey(problem);
      const legacyKey = legacyProblemKey(problem);
      progress.problemStatus[key] = status;
      if (legacyKey !== key && legacyKey in progress.problemStatus) {
        delete progress.problemStatus[legacyKey];
      }
      if (change.type === 'review-problem' || status === 'stuck') {
        recordReview(progress, problem);
        scheduleReview(progress, problem, now);
      } else if (status === 'mastered' || status === 'skipped') {
        delete progress.reviewSchedule[key];
      }
      break;
    }
    case 'review-result': {
      const problem = visual.problems.find((item) => item.id === change.problemId);
      requireChange(problem && problem.statement === change.statement, '题面已更新，请刷新后核对本题。', 409);
      requireChange(typeof change.correct === 'boolean', '复盘结果无效');
      const key = problemKey(problem);
      let entry = progress.reviewSchedule[key];
      if (!entry && (progress.problemStatus[key] ?? problem.status) === 'stuck') {
        // Problems marked 不稳 before scheduling existed start at stage 0, due today.
        entry = progress.reviewSchedule[key] = {
          stage: 0, due: localDateKey(now), label: problem.label, misses: 1, lastReviewedAt: null,
        };
      }
      requireChange(entry, '这道题当前不在复盘排期里。', 409);
      entry.lastReviewedAt = new Date(now).toISOString();
      if (change.correct) {
        const nextStage = entry.stage + 1;
        if (nextStage >= REVIEW_INTERVALS.length) {
          delete progress.reviewSchedule[key];
          progress.problemStatus[key] = 'mastered';
          setReviewPitfallChecked(progress, problem, true);
        } else {
          entry.stage = nextStage;
          entry.due = addDaysKey(now, REVIEW_INTERVALS[nextStage]);
        }
      } else {
        entry.stage = 0;
        entry.misses = (entry.misses || 0) + 1;
        entry.due = addDaysKey(now, REVIEW_INTERVALS[0]);
        progress.problemStatus[key] = 'stuck';
        setReviewPitfallChecked(progress, problem, false);
      }
      break;
    }
    case 'node-mastery': {
      const node = visual.graph.layers.flatMap((layer) => layer.nodes).find((item) => item.id === change.nodeId);
      requireChange(node, '知识点已更新，请刷新后再试。', 409);
      requireChange(masteryValues.includes(change.mastery), '掌握状态无效');
      progress.nodeMastery[nodeKey(node)] = change.mastery;
      break;
    }
    case 'add-pitfall': {
      const title = typeof change.title === 'string' ? change.title.trim() : '';
      const checkAction = typeof change.checkAction === 'string' ? change.checkAction.trim() : '';
      requireChange(title.length > 0 && title.length <= 200 && checkAction.length <= 1500, '请填写薄弱点标题和简短的自查动作');
      requireChange(pitfallCategories.includes(change.category), '薄弱点类型无效');
      const derived = change.category === 'derived';
      const symptom = derived
        ? '已确认能独立现场推导。'
        : change.category === 'memorize'
          ? '需要隔天复背，结合符号规律巩固。'
          : '';
      const candidate = {
        id: 'personal_' + crypto.randomUUID(),
        title,
        checkAction,
        symptom,
        checked: derived,
        category: change.category,
      };
      const key = pitfallKey(candidate);
      delete progress.hiddenPitfalls[key];
      progress.pitfallChecked[key] = derived;
      const existing = progress.personalPitfalls.find((item) => pitfallKey(item) === key);
      if (existing) {
        existing.category = change.category;
        existing.symptom = symptom;
        existing.checked = derived;
      } else {
        progress.personalPitfalls.unshift(candidate);
      }
      break;
    }
    case 'check-pitfall':
    case 'delete-pitfall': {
      const pitfall = visual.pitfalls.find((item) => item.id === change.pitfallId);
      requireChange(pitfall, '薄弱点已更新，请刷新后再试。', 409);
      const key = pitfallKey(pitfall);
      if (change.type === 'delete-pitfall') {
        progress.personalPitfalls = progress.personalPitfalls.filter((item) => item.id !== pitfall.id);
        progress.hiddenPitfalls[key] = true;
      } else {
        requireChange(typeof change.checked === 'boolean', '自查勾选状态无效');
        progress.pitfallChecked[key] = change.checked;
      }
      break;
    }
    default:
      requireChange(false, '未知的学习状态操作');
  }
  return progress;
}
