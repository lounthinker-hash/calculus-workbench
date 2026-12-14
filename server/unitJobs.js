// Background jobs for the two-step material pipeline:
//   生成 (generate): chapter outline → for each section: Codex blueprint → Antigravity lecture → chapter capstone
//   校验 (verify):   for each section: Codex independent check → auto-apply exact fixes → save report
// One job at a time (engines are heavy). Progress lives in memory + per-section meta (gen / verify).
import crypto from 'node:crypto';
import { loadConfig } from './config.js';
import { classifyEngineError } from './engineErrors.js';
import { cancelRun, runAntigravityTask, runCodexTask } from './engines.js';
import { createSourceGuard, describeChanges } from './sourceGuard.js';
import { coursePlanSections } from './courseScope.js';
import {
  CAPSTONE_LECTURE_INSTRUCTION,
  DEFAULT_LECTURE_INSTRUCTION,
  applyLectureFixes,
  applyProblemFixes,
  buildAntigravityPrompt,
  buildCapstonePrompt,
  buildChapterOutlinePrompt,
  buildSectionGeneratePrompt,
  buildVerifyPrompt,
  parseVerifyFixes,
  summarizeVerifyReport,
} from './generation.js';
import {
  createChapter,
  extractBlueprintVisualBlock,
  getBaseVisual,
  getChapter,
  getStoredVisual,
  listChapters,
  readStyleGuide,
  stripBlueprintVisualBlock,
  updateChapter,
} from './storage.js';
import { ensureSectionChapter, getLearningPath, readUnits, writeUnits } from './units.js';

// Errors that will fail every following section too: stop the job instead of burning through the queue.
const FATAL_KINDS = new Set(['auth', 'quota', 'missing', 'protected']);

let activeJob = null;
let lastJob = null;

class JobCancelled extends Error {}

function nowIso() {
  return new Date().toISOString();
}

function publicJob(job) {
  return {
    id: job.id,
    kind: job.kind,
    scope: job.scope,
    unitId: job.unitId,
    unitTitle: job.unitTitle,
    phase: job.phase,
    statusText: job.statusText,
    startedAt: job.startedAt,
    currentChapterId: job.currentChapterId,
    items: job.items.map((it) => ({
      chapterId: it.chapterId,
      title: it.title,
      sectionKey: it.sectionKey,
      kind: it.kind,
      status: it.status,
      step: it.step,
      error: it.error,
    })),
  };
}

export function getJobsState() {
  return { active: activeJob ? publicJob(activeJob) : null, last: lastJob };
}

export function resetJobsForTests() {
  activeJob = null;
  lastJob = null;
}

export function getActiveJobPromiseForTests() {
  return activeJob?.promise || Promise.resolve(null);
}

/** On server start, sections left mid-run by a crash/restart become retryable. */
export function recoverInterruptedJobs(courseRoot) {
  let recovered = 0;
  for (const ch of listChapters(courseRoot)) {
    const patch = {};
    if (ch.gen?.state === 'running') {
      patch.gen = {
        state: 'error',
        step: ch.gen.step || null,
        finishedAt: nowIso(),
        error: {
          errorKind: 'crash',
          errorTitle: '后端重启，生成中断',
          hint: '再点一次「生成本章资料」，会从中断的小节继续。',
          message: '后端重启，生成中断',
        },
      };
    } else if (ch.gen?.state === 'queued') {
      patch.gen = null;
    }
    if (ch.verify?.state === 'running') {
      patch.verify = {
        state: 'error',
        finishedAt: nowIso(),
        error: { errorKind: 'crash', errorTitle: '后端重启，校验中断', hint: '重新点「校验」即可。', message: '后端重启，校验中断' },
      };
    }
    if (Object.keys(patch).length > 0) {
      updateChapter(courseRoot, ch.id, { ...patch, touchUpdatedAt: false });
      recovered += 1;
    }
  }
  return recovered;
}

export function cancelActiveJob() {
  if (!activeJob) return false;
  activeJob.cancelled = true;
  if (activeJob.runId) {
    try {
      activeJob.deps.cancelFn(activeJob.runId);
    } catch {
      // ignore
    }
  }
  return true;
}

function writeGen(courseRoot, chapterId, gen) {
  return updateChapter(courseRoot, chapterId, { gen, touchUpdatedAt: false });
}

function writeVerify(courseRoot, chapterId, verify) {
  return updateChapter(courseRoot, chapterId, { verify, touchUpdatedAt: false });
}

function errorInfo(err) {
  const message = (err && err.message) || '引擎运行出错';
  return { message, ...classifyEngineError(message) };
}

async function runEngine(job, engine, prompt) {
  if (job.cancelled) throw new JobCancelled();
  const { config, codexRunner, agyRunner, cancelFn, sourceGuard } = job.deps;
  const before = await sourceGuard.snapshot();
  if (job.cancelled) throw new JobCancelled();
  const onEvent = (ev) => {
    if (ev?.type === 'status' && ev.status) job.engineStatus = ev.status;
    if (ev?.type === 'delta' && typeof ev.text === 'string') job.engineStatus = `正在写讲义（已 ${ev.text.length} 字）…`;
  };
  const started =
    engine === 'codex'
      ? codexRunner({ cwd: job.courseRoot, prompt, model: config.codexModel, effort: config.codexEffort, config, onEvent })
      : agyRunner({ cwd: job.courseRoot, prompt, model: config.agyModel, effort: config.agyEffort, config, onEvent });
  job.runId = started?.runId || null;
  if (job.cancelled && job.runId) {
    try {
      cancelFn(job.runId);
    } catch {
      // ignore
    }
  }
  let result;
  try {
    try {
      result = await started.promise;
    } finally {
      // Checked even when the engine failed or was stopped: it may already have touched files.
      const changes = sourceGuard.compare(before, await sourceGuard.snapshot());
      if (changes.length > 0) throw new Error(`原始资料被改动：${describeChanges(changes)}`);
    }
    if (job.cancelled || result?.cancelled) throw new JobCancelled();
    if (!result?.text || !result.text.trim()) throw new Error('引擎没有返回内容');
    return result;
  } finally {
    job.runId = null;
  }
}

function setStatus(job, text) {
  job.statusText = text;
  job.engineStatus = '';
}

function sectionNeighbors(unit, sectionKey) {
  const plan = coursePlanSections(unit?.plan);
  const idx = plan.findIndex((p) => p.key === sectionKey);
  if (idx === -1) return { prevTitle: '', nextTitle: '' };
  const fmt = (p) => (p ? `§${p.key} ${p.title}` : '');
  return { prevTitle: fmt(plan[idx - 1]), nextTitle: fmt(plan[idx + 1]) };
}

/** 返回不合格原因；合格返回空串。 */
function visualProblem(visual) {
  if (!visual) return '没有返回可读取的题目数据块';
  const practice = visual.problems.filter((p) => p.tier !== 'demo');
  if (practice.length === 0) return '没有可练习的题目';
  const bad = practice.filter((p) => !p.keySteps?.trim());
  if (bad.length > 0) return `${bad.length} 道题缺少步骤与答案（${bad.map((p) => p.label).join('、')}）`;
  return '';
}

function hasGeneratedBlueprint(courseRoot, chapter) {
  if (!chapter?.blueprint?.trim()) return false;
  // Older sections keep their problems only in visual.json; they are complete too and must not be regenerated.
  return (
    !visualProblem(extractBlueprintVisualBlock(chapter.blueprint)) || !visualProblem(getStoredVisual(courseRoot, chapter.id))
  );
}

/** Find or create this unit's capstone section and remember it in units.json. */
export function ensureCapstoneChapter(courseRoot, unitId) {
  const units = readUnits(courseRoot);
  const unit = units.find((u) => u.id === unitId);
  if (!unit) throw Object.assign(new Error('未找到对应的章'), { status: 404 });
  const existing = listChapters(courseRoot).find(
    (c) => c.unitId === unit.id && (c.kind === 'capstone' || c.id === unit.capstoneChapterId)
  );
  let chapter;
  let created = false;
  if (existing) {
    chapter = getChapter(courseRoot, existing.id);
  } else {
    const chapterLabel = unit.title.split(/\s+/)[0] || unit.title;
    chapter = createChapter(courseRoot, {
      title: `${chapterLabel} · 本章综合`,
      subtitle: `${unit.title} · 跨节综合与期末题型`,
      unitId: unit.id,
      sectionKey: `${unit.order}.99`,
      kind: 'capstone',
    });
    created = true;
  }
  if (unit.capstoneChapterId !== chapter.id) {
    writeUnits(
      courseRoot,
      units.map((u) => (u.id === unit.id ? { ...u, capstoneChapterId: chapter.id } : u))
    );
  }
  return { chapter, created };
}

function makeItem(chapter, overrides = {}) {
  return {
    chapterId: chapter.id,
    title: chapter.title,
    sectionKey: chapter.sectionKey || null,
    kind: chapter.kind || 'section',
    status: 'pending',
    step: null,
    error: null,
    ...overrides,
  };
}

function buildItems(courseRoot, { kind, unit, chapterIds, force, includeCapstone }) {
  let chapters = [];
  if (Array.isArray(chapterIds) && chapterIds.length > 0) {
    chapters = chapterIds.map((id) => getChapter(courseRoot, id)).filter(Boolean);
  } else if (unit) {
    if (kind === 'generate') {
      for (const p of coursePlanSections(unit.plan)) ensureSectionChapter(courseRoot, unit.id, p.key);
    }
    const pathUnit = getLearningPath(courseRoot).units.find((u) => u.id === unit.id);
    chapters = coursePlanSections(pathUnit?.sections)
      .filter((s) => s.type === 'chapter')
      .map((s) => getChapter(courseRoot, s.chapterId))
      .filter(Boolean);
    if (includeCapstone && kind === 'generate') {
      chapters.push(ensureCapstoneChapter(courseRoot, unit.id).chapter);
    } else if (kind === 'verify' && pathUnit?.capstone?.chapterId) {
      const cap = getChapter(courseRoot, pathUnit.capstone.chapterId);
      if (cap) chapters.push(cap);
    }
  }

  return chapters.map((ch) => {
    if (kind === 'generate') {
      const complete = hasGeneratedBlueprint(courseRoot, ch) && Boolean(ch.polished?.trim());
      return makeItem(ch, !force && complete ? { status: 'skipped' } : {});
    }
    return makeItem(ch, ch.polished?.trim() ? {} : { status: 'skipped', error: { errorTitle: '还没有讲义，跳过校验' } });
  });
}

async function generateItem(job, item, ctx) {
  const { courseRoot } = job;
  let chapter = getChapter(courseRoot, item.chapterId);
  if (!chapter) throw new Error('小节已被删除');
  const startedAt = nowIso();
  const isCapstone = item.kind === 'capstone';
  let regenerated = false;

  if (job.force || !hasGeneratedBlueprint(courseRoot, chapter)) {
    item.step = 'blueprint';
    writeGen(courseRoot, item.chapterId, { state: 'running', step: 'blueprint', startedAt, finishedAt: null, error: null });
    setStatus(job, `Codex 正在按教材为「${chapter.title}」出骨架与题单…`);
    let prompt;
    if (isCapstone && ctx.unit) {
      const digests = job.items
        .filter((it) => it.kind !== 'capstone')
        .map((it) => {
          const c = getChapter(courseRoot, it.chapterId);
          return { title: it.title, digest: stripBlueprintVisualBlock(c?.blueprint || '') };
        });
      prompt = buildCapstonePrompt({ unit: ctx.unit, courseRoot, outline: ctx.outline, sectionDigests: digests });
    } else {
      prompt = buildSectionGeneratePrompt({
        unit: ctx.unit,
        chapter,
        courseRoot,
        outline: ctx.outline,
        ...sectionNeighbors(ctx.unit, chapter.sectionKey),
      });
    }
    const res = await runEngine(job, 'codex', prompt);
    const visual = extractBlueprintVisualBlock(res.text);
    const problem = visualProblem(visual);
    if (problem) {
      // Keep the raw reply only when there is nothing to lose; never overwrite an existing blueprint.
      if (!chapter.blueprint?.trim()) updateChapter(courseRoot, item.chapterId, { blueprint: res.text, touchUpdatedAt: false });
      throw new Error(`题目数据不合格：${problem}`);
    }
    chapter = updateChapter(courseRoot, item.chapterId, {
      blueprint: res.text,
      visual,
      snapshot: true,
    });
    regenerated = true;
  }

  if (job.force || regenerated || !chapter.polished?.trim()) {
    item.step = 'lecture';
    writeGen(courseRoot, item.chapterId, { state: 'running', step: 'lecture', startedAt, finishedAt: null, error: null });
    setStatus(job, `Antigravity 正在把「${chapter.title}」写成讲义…`);
    const prompt = buildAntigravityPrompt({
      unit: ctx.unit,
      chapter,
      instruction: isCapstone ? CAPSTONE_LECTURE_INSTRUCTION : DEFAULT_LECTURE_INSTRUCTION,
      styleGuide: ctx.styleGuide,
      mode: 'polish',
      courseRoot,
    });
    const res = await runEngine(job, 'agy', prompt);
    chapter = updateChapter(courseRoot, item.chapterId, {
      polished: res.text,
      snapshot: true,
    });
    regenerated = true;
  }

  updateChapter(courseRoot, item.chapterId, {
    gen: { state: 'done', step: null, startedAt, finishedAt: nowIso(), error: null },
    // New content makes an old verification report stale.
    ...(regenerated ? { verify: null } : {}),
    touchUpdatedAt: false,
  });
}

async function verifyItem(job, item, ctx) {
  const { courseRoot } = job;
  const chapter = getChapter(courseRoot, item.chapterId);
  if (!chapter) throw new Error('小节已被删除');
  item.step = 'verify';
  const startedAt = nowIso();
  writeVerify(courseRoot, item.chapterId, { state: 'running', startedAt, finishedAt: null, error: null });
  setStatus(job, `Codex 正在对照教材校验「${chapter.title}」…`);
  const res = await runEngine(job, 'codex', buildVerifyPrompt({ unit: ctx.unit, chapter, courseRoot }));

  // Re-read: the learner may have edited the lecture while the check was running.
  const fresh = getChapter(courseRoot, item.chapterId);
  const fixes = parseVerifyFixes(res.text);
  const patch = { verifyReport: res.text, touchUpdatedAt: false };
  let lectureApplied = 0;
  let lectureSkipped = 0;
  let problemApplied = 0;
  if (fixes?.lectureFixes?.length) {
    const r = applyLectureFixes(fresh.polished, fixes.lectureFixes);
    lectureApplied = r.applied;
    lectureSkipped = r.skipped;
    if (r.applied > 0) {
      patch.polished = r.text;
      patch.snapshot = true;
    }
  }
  if (fixes?.problemFixes?.length) {
    const base = getBaseVisual(courseRoot, item.chapterId);
    if (base && Array.isArray(base.problems)) {
      const r = applyProblemFixes(base.problems, fixes.problemFixes);
      problemApplied = r.applied;
      if (r.applied > 0) patch.visual = { ...base, problems: r.problems };
    }
  }
  const sum = summarizeVerifyReport(res.text);
  patch.verify = {
    state: 'done',
    startedAt,
    finishedAt: nowIso(),
    error: null,
    summary: sum.summary,
    issues: sum.issues,
    high: sum.high,
    mid: sum.mid,
    low: sum.low,
    fixed: lectureApplied + problemApplied,
    unapplied: lectureSkipped,
  };
  updateChapter(courseRoot, item.chapterId, patch);
}

function fatalMessage(info) {
  // For protected sources the learner needs the file list, not just the reason.
  return `${info.errorTitle}：${info.errorKind === 'protected' ? `${info.message}。` : ''}${info.hint}`;
}

function finishJob(job, state, message = '') {
  const counts = { done: 0, error: 0, skipped: 0 };
  for (const it of job.items) {
    if (it.status === 'done') counts.done += 1;
    else if (it.status === 'error') counts.error += 1;
    else if (it.status === 'skipped') counts.skipped += 1;
  }
  lastJob = {
    id: job.id,
    kind: job.kind,
    scope: job.scope,
    unitId: job.unitId,
    unitTitle: job.unitTitle,
    state,
    message,
    startedAt: job.startedAt,
    finishedAt: nowIso(),
    doneCount: counts.done,
    errorCount: counts.error,
    skippedCount: counts.skipped,
    items: publicJob(job).items,
  };
  if (activeJob === job) activeJob = null;
  return lastJob;
}

function clearPending(job) {
  for (const it of job.items) {
    if (it.status === 'pending' || it.status === 'running') {
      it.status = 'skipped';
      if (job.kind === 'generate') {
        try {
          const ch = getChapter(job.courseRoot, it.chapterId);
          if (ch?.gen?.state === 'queued' || ch?.gen?.state === 'running') writeGen(job.courseRoot, it.chapterId, null);
        } catch {
          // ignore
        }
      } else {
        try {
          const ch = getChapter(job.courseRoot, it.chapterId);
          if (ch?.verify?.state === 'running') writeVerify(job.courseRoot, it.chapterId, null);
        } catch {
          // ignore
        }
      }
    }
  }
}

async function runJob(job) {
  const { courseRoot } = job;
  const units = readUnits(courseRoot);
  const unit = job.unitId ? units.find((u) => u.id === job.unitId) || null : null;
  const ctx = { unit, outline: unit?.overviewNote || '', styleGuide: readStyleGuide(courseRoot) };

  try {
    if (job.kind === 'generate' && job.scope === 'unit' && unit && (job.force || !ctx.outline.trim())) {
      job.phase = 'outline';
      setStatus(job, `Codex 正在为「${unit.title}」做整章备课分配…`);
      try {
        const res = await runEngine(job, 'codex', buildChapterOutlinePrompt({ unit, courseRoot }));
        ctx.outline = res.text.trim();
        const latest = readUnits(courseRoot);
        writeUnits(
          courseRoot,
          latest.map((u) => (u.id === unit.id ? { ...u, overviewNote: ctx.outline } : u))
        );
      } catch (err) {
        if (err instanceof JobCancelled) throw err;
        const info = errorInfo(err);
        if (FATAL_KINDS.has(info.errorKind)) {
          job.fatal = info;
          throw err;
        }
        job.outlineError = info; // non-fatal: sections can still be generated without the outline
      }
    }

    job.phase = 'sections';
    for (const item of job.items) {
      if (item.status === 'skipped') continue;
      if (job.cancelled) throw new JobCancelled();
      job.currentChapterId = item.chapterId;
      item.status = 'running';
      try {
        if (job.kind === 'generate') await generateItem(job, item, ctx);
        else await verifyItem(job, item, ctx);
        item.status = 'done';
        item.step = null;
      } catch (err) {
        if (err instanceof JobCancelled) throw err;
        const info = errorInfo(err);
        item.status = 'error';
        item.error = info;
        const failed = { state: 'error', step: item.step, finishedAt: nowIso(), error: info };
        if (job.kind === 'generate') writeGen(courseRoot, item.chapterId, failed);
        else writeVerify(courseRoot, item.chapterId, failed);
        if (FATAL_KINDS.has(info.errorKind)) {
          job.fatal = info;
          break;
        }
      }
    }

    job.currentChapterId = null;
    if (job.fatal) {
      clearPending(job);
      return finishJob(job, 'error', fatalMessage(job.fatal));
    }
    const errors = job.items.filter((it) => it.status === 'error').length;
    return finishJob(job, errors > 0 ? 'error' : 'done', errors > 0 ? `${errors} 个小节失败，可以再点一次继续` : '');
  } catch (err) {
    clearPending(job);
    if (err instanceof JobCancelled) return finishJob(job, 'cancelled', '已停止');
    const info = job.fatal || errorInfo(err);
    return finishJob(job, 'error', fatalMessage(info));
  }
}

/**
 * Start a generate/verify job.
 * - scope 'unit': unitId given → whole chapter (generate creates missing sections, outline and capstone).
 * - scope 'sections': chapterIds given → just those sections.
 */
export function startJob(courseRoot, options = {}, deps = {}) {
  if (activeJob) {
    throw Object.assign(new Error(`正在${activeJob.kind === 'generate' ? '生成' : '校验'}「${activeJob.unitTitle || '资料'}」，请等它完成或先停止`), {
      status: 409,
    });
  }
  const kind = options.kind === 'verify' ? 'verify' : 'generate';
  const config = deps.config || loadConfig();
  const fullDeps = {
    config,
    codexRunner: deps.codexRunner || runCodexTask,
    agyRunner: deps.agyRunner || runAntigravityTask,
    cancelFn: deps.cancelFn || cancelRun,
    sourceGuard: deps.sourceGuard || createSourceGuard(courseRoot, config.atriDir),
  };

  const chapterIds = Array.isArray(options.chapterIds) ? options.chapterIds.filter((x) => typeof x === 'string') : null;
  const units = readUnits(courseRoot);
  let unitId = typeof options.unitId === 'string' ? options.unitId : null;
  if (!unitId && chapterIds?.length) unitId = getChapter(courseRoot, chapterIds[0])?.unitId || null;
  const unit = unitId ? units.find((u) => u.id === unitId) || null : null;
  if (!unit && !chapterIds?.length) throw Object.assign(new Error('未找到对应的章'), { status: 404 });

  const scope = chapterIds?.length ? 'sections' : 'unit';
  const includeCapstone = options.includeCapstone ?? config.chapterCapstone !== false;
  const force = Boolean(options.force);
  const items = buildItems(courseRoot, { kind, unit: scope === 'unit' ? unit : null, chapterIds, force, includeCapstone });
  if (items.length === 0) throw Object.assign(new Error('没有可处理的小节'), { status: 400 });

  const job = {
    id: `job_${crypto.randomBytes(4).toString('hex')}`,
    kind,
    scope,
    unitId: unit?.id || null,
    unitTitle: unit?.title || items[0]?.title || '',
    force,
    phase: 'queued',
    statusText: '准备中…',
    engineStatus: '',
    startedAt: nowIso(),
    currentChapterId: null,
    items,
    courseRoot,
    deps: fullDeps,
    cancelled: false,
    runId: null,
    promise: null,
  };

  const needsOutline = kind === 'generate' && scope === 'unit' && unit && (force || !unit.overviewNote?.trim());
  if (!needsOutline && items.every((it) => it.status === 'skipped')) {
    const summary = finishJob(job, 'done', kind === 'generate' ? '本章资料已经齐全，没有需要生成的小节' : '没有可校验的讲义');
    return { started: false, job: null, last: summary };
  }

  if (kind === 'generate') {
    for (const it of items) {
      if (it.status === 'pending') writeGen(courseRoot, it.chapterId, { state: 'queued', step: null, startedAt: null, finishedAt: null, error: null });
    }
  }
  activeJob = job;
  job.promise = runJob(job);
  return { started: true, job: publicJob(job) };
}

/** Live status line for the UI: job-level status plus the engine's own progress message. */
export function getJobsStateWithStatus() {
  const state = getJobsState();
  if (state.active && activeJob?.engineStatus) {
    state.active.engineStatus = activeJob.engineStatus;
  }
  return state;
}
