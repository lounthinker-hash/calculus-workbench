import type {
  AuthSessionResponse,
  BlueprintImportInput,
  BlueprintVisual,
  ChapterDetail,
  ChapterOverview,
  ChapterSummary,
  ConfigResponse,
  ContinueAction,
  DueReview,
  ExamPoolItem,
  ExamResult,
  JobsState,
  LearningPathChapterItem,
  LearningPathPlanItem,
  LearningPathResponse,
  LearningPathUnit,
  LocalTranscriptSummary,
  MasteryKind,
  NextSectionResult,
  ParsedTranscript,
  PitfallCategory,
  ProblemStatus,
  SectionProgressStatus,
  StudyOverview,
  StudyProgressChange,
  TreeNode,
  VisualPitfall,
  VisualProblem,
} from './types';
import { contentKey, type BlueprintPreview } from './utils/blueprintDocument';

interface RawUnitSeed {
  id: string;
  title: string;
  order: number;
  plan: Array<{ key: string; title: string }>;
  overviewNote: string;
  capstoneChapterId: string | null;
}

interface DemoBundle {
  chapters: ChapterDetail[];
  units: RawUnitSeed[];
  styleGuide: string;
  tree: TreeNode[];
  rawTexts: Record<string, string>;
}

interface ReviewEntry {
  stage: number;
  due: string;
  label: string;
  misses: number;
  lastReviewedAt: string | null;
}

interface StoredProgress {
  problemStatus: Record<string, ProblemStatus>;
  nodeMastery: Record<string, MasteryKind>;
  pitfallChecked: Record<string, boolean>;
  hiddenPitfalls: Record<string, boolean>;
  personalPitfalls: VisualPitfall[];
  reviewSchedule: Record<string, ReviewEntry>;
}

interface StoredChapterMeta {
  completedAt: string | null;
  lastOpenedAt: string | null;
  sectionProgress: Record<string, SectionProgressStatus>;
  resumeNote: string;
}

interface DemoState {
  progressByChapter: Record<string, StoredProgress>;
  metaByChapter: Record<string, StoredChapterMeta>;
  examResults: ExamResult[];
}

const STORAGE_KEY = 'cs_pages_demo_v1';
const REVIEW_INTERVALS = [1, 3, 7];
const ONLINE_ONLY_ERR = '在线静态试用版仅展示第四章交互讲义与练习，AI 辅导与本地生成请下载源码运行 npm run demo。';

let bundlePromise: Promise<DemoBundle> | null = null;
function loadBundle(): Promise<DemoBundle> {
  if (!bundlePromise) {
    bundlePromise = fetch('./demo/bundle.json').then(async (res) => {
      if (!res.ok) throw new Error(`无法加载示范课程数据 (${res.status})`);
      return (await res.json()) as DemoBundle;
    });
  }
  return bundlePromise;
}

function emptyProgress(): StoredProgress {
  return {
    problemStatus: {},
    nodeMastery: {},
    pitfallChecked: {},
    hiddenPitfalls: {},
    personalPitfalls: [],
    reviewSchedule: {},
  };
}

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      return {
        progressByChapter: parsed.progressByChapter || {},
        metaByChapter: parsed.metaByChapter || {},
        examResults: Array.isArray(parsed.examResults) ? parsed.examResults : [],
      };
    }
  } catch {
    // ignore corrupted local storage
  }
  return { progressByChapter: {}, metaByChapter: {}, examResults: [] };
}

function saveState(state: DemoState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function localDateKey(date = new Date()): string {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysKey(date: Date, days: number): string {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

function dayDiff(fromKey: string, toKey: string): number {
  return Math.round((Date.parse(`${toKey}T12:00:00`) - Date.parse(`${fromKey}T12:00:00`)) / 86400000);
}

const canonicalTier = (tier: string) => (tier === 'independent' ? 'warmup' : tier === 'spaced' ? 'challenge' : tier);
const problemKey = (p: VisualProblem) => 'p_' + contentKey(`${canonicalTier(p.tier)}\n${p.statement}`);
const nodeKey = (n: { title: string; formula?: string }) => 'n_' + contentKey(`${n.title}\n${n.formula || ''}`);
const pitfallKey = (pit: VisualPitfall) => 'pit_' + contentKey(`${pit.title}\n${pit.checkAction}`);
const isPractice = (p: VisualProblem) => p.tier !== 'demo' && Boolean(p.statement?.trim());

function applyProgressToVisual(visual: BlueprintVisual | null, progress: StoredProgress): BlueprintVisual | null {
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
          ...node,
          mastery: progress.nodeMastery[nodeKey(node)] ?? node.mastery,
        })),
      })),
    },
    problems: visual.problems.map((problem) => ({
      ...problem,
      status: progress.problemStatus[problemKey(problem)] ?? problem.status ?? 'todo',
    })),
    pitfalls: [
      ...progress.personalPitfalls,
      ...visual.pitfalls.filter((entry) => !personalIds.has(entry.id) && !personalKeys.has(pitfallKey(entry))),
    ]
      .filter((entry) => !progress.hiddenPitfalls[pitfallKey(entry)])
      .map((entry) => ({
        ...entry,
        checked: progress.pitfallChecked[pitfallKey(entry)] ?? entry.checked ?? false,
      })),
  };
}

function hydrateChapter(base: ChapterDetail, state: DemoState): ChapterDetail {
  const meta = state.metaByChapter[base.id];
  const progress = state.progressByChapter[base.id] || emptyProgress();
  return {
    ...base,
    completedAt: meta ? meta.completedAt : base.completedAt ?? null,
    lastOpenedAt: meta ? meta.lastOpenedAt : base.lastOpenedAt ?? null,
    sectionProgress: meta ? meta.sectionProgress : base.sectionProgress || {},
    resumeNote: meta ? meta.resumeNote : base.resumeNote || '',
    visual: applyProgressToVisual(base.visual, progress),
  };
}

function toSummary(ch: ChapterDetail): ChapterSummary {
  return {
    id: ch.id,
    title: ch.title,
    subtitle: ch.subtitle,
    unitId: ch.unitId,
    sectionKey: ch.sectionKey,
    kind: ch.kind,
    completedAt: ch.completedAt,
    lastOpenedAt: ch.lastOpenedAt,
    prefetch: ch.prefetch,
    gen: ch.gen,
    verify: ch.verify,
    attachments: ch.attachments,
    resumeNote: ch.resumeNote,
    sectionProgress: ch.sectionProgress,
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt,
    hasBlueprint: ch.hasBlueprint,
    hasPolished: ch.hasPolished,
    hasVisual: ch.hasVisual,
  };
}

function buildLearningPath(bundle: DemoBundle, state: DemoState): LearningPathResponse {
  const hydrated = bundle.chapters.map((ch) => hydrateChapter(ch, state));
  const byKey = new Map<string, ChapterDetail>();
  for (const ch of hydrated) {
    if (ch.sectionKey) byKey.set(ch.sectionKey, ch);
  }
  const units: LearningPathUnit[] = bundle.units.map((u) => {
    const sections: Array<LearningPathChapterItem | LearningPathPlanItem> = [];
    let completedCount = 0;
    let generatedCount = 0;
    for (const p of u.plan) {
      const ch = byKey.get(p.key);
      if (ch && ch.unitId === u.id) {
        const probs = (ch.visual?.problems || []).filter(isPractice);
        const secVals = Object.values(ch.sectionProgress || {});
        if (ch.completedAt) completedCount += 1;
        if (ch.hasPolished) generatedCount += 1;
        sections.push({
          type: 'chapter',
          chapterId: ch.id,
          unitId: u.id,
          sectionKey: ch.sectionKey || p.key,
          kind: ch.kind || 'section',
          title: ch.title,
          subtitle: ch.subtitle,
          completedAt: ch.completedAt || null,
          lastOpenedAt: ch.lastOpenedAt || null,
          updatedAt: ch.updatedAt,
          prefetch: null,
          gen: null,
          verify: null,
          hasBlueprint: ch.hasBlueprint,
          hasPolished: ch.hasPolished,
          hasVisual: Boolean(ch.hasVisual),
          attachmentsCount: 0,
          problemTotal: probs.length,
          problemMastered: probs.filter((item) => item.status === 'mastered').length,
          problemStuck: probs.filter((item) => item.status === 'stuck').length,
          sectionSolid: secVals.filter((v) => v === 'solid').length,
          sectionLearning: secVals.filter((v) => v === 'learning').length,
        });
      } else {
        sections.push({
          type: 'plan',
          unitId: u.id,
          sectionKey: p.key,
          planTitle: p.title,
          title: `${p.key} ${p.title}`,
        });
      }
    }
    const cap = u.capstoneChapterId ? hydrated.find((c) => c.id === u.capstoneChapterId) || null : null;
    const capItem: LearningPathChapterItem | null = cap
      ? (() => {
          const probs = (cap.visual?.problems || []).filter(isPractice);
          const secVals = Object.values(cap.sectionProgress || {});
          return {
            type: 'chapter',
            chapterId: cap.id,
            unitId: u.id,
            sectionKey: cap.sectionKey || '4.99',
            kind: 'capstone',
            title: cap.title,
            subtitle: cap.subtitle,
            completedAt: cap.completedAt || null,
            lastOpenedAt: cap.lastOpenedAt || null,
            updatedAt: cap.updatedAt,
            prefetch: null,
            gen: null,
            verify: null,
            hasBlueprint: cap.hasBlueprint,
            hasPolished: cap.hasPolished,
            hasVisual: Boolean(cap.hasVisual),
            attachmentsCount: 0,
            problemTotal: probs.length,
            problemMastered: probs.filter((item) => item.status === 'mastered').length,
            problemStuck: probs.filter((item) => item.status === 'stuck').length,
            sectionSolid: secVals.filter((v) => v === 'solid').length,
            sectionLearning: secVals.filter((v) => v === 'learning').length,
          };
        })()
      : null;
    return {
      id: u.id,
      title: u.title,
      order: u.order,
      overviewNote: u.overviewNote,
      capstoneChapterId: u.capstoneChapterId,
      completedCount,
      plannedCount: u.plan.length,
      generatedCount,
      verifiedCount: 0,
      sections,
      capstone: capItem,
    };
  });
  return { units, unassigned: [] };
}

function applyStudyChangeLocal(progress: StoredProgress, visual: BlueprintVisual, change: StudyProgressChange): void {
  const now = new Date();
  const today = localDateKey(now);
  switch (change.type) {
    case 'problem-status':
    case 'review-problem': {
      const problem = visual.problems.find((item) => item.id === change.problemId);
      if (!problem || problem.statement !== change.statement) throw new Error('题面已更新，请刷新后核对本题。');
      const status: ProblemStatus = change.type === 'review-problem' ? 'stuck' : change.status;
      const key = problemKey(problem);
      progress.problemStatus[key] = status;
      if (change.type === 'review-problem' || status === 'stuck') {
        const revId = 'review_' + key;
        let existing = progress.personalPitfalls.find((entry) => entry.id === revId);
        if (!existing) {
          existing = {
            id: revId,
            title: `${problem.label}：不稳待复盘`,
            symptom: '',
            checkAction: problem.checkAction?.trim() || '遮住提示重写第一步，算完后核对原题条件和结果。',
            category: 'mistake',
            checked: false,
          };
          progress.personalPitfalls.unshift(existing);
        }
        progress.pitfallChecked[pitfallKey(existing)] = false;
        delete progress.hiddenPitfalls[pitfallKey(existing)];
        progress.reviewSchedule[key] = {
          stage: 0,
          due: addDaysKey(now, REVIEW_INTERVALS[0]),
          label: problem.label,
          misses: (progress.reviewSchedule[key]?.misses || 0) + 1,
          lastReviewedAt: progress.reviewSchedule[key]?.lastReviewedAt || null,
        };
      } else if (status === 'mastered' || status === 'skipped') {
        delete progress.reviewSchedule[key];
      }
      break;
    }
    case 'review-result': {
      const problem = visual.problems.find((item) => item.id === change.problemId);
      if (!problem || problem.statement !== change.statement) throw new Error('题面已更新，请刷新后核对本题。');
      const key = problemKey(problem);
      let entry = progress.reviewSchedule[key];
      if (!entry && (progress.problemStatus[key] ?? problem.status) === 'stuck') {
        entry = progress.reviewSchedule[key] = { stage: 0, due: today, label: problem.label, misses: 1, lastReviewedAt: null };
      }
      if (!entry) throw new Error('这道题当前不在复盘排期里。');
      entry.lastReviewedAt = now.toISOString();
      const setPitChecked = (checked: boolean) => {
        const pit = progress.personalPitfalls.find((item) => item.id === 'review_' + key);
        if (pit) progress.pitfallChecked[pitfallKey(pit)] = checked;
      };
      if (change.correct) {
        const nextStage = entry.stage + 1;
        if (nextStage >= REVIEW_INTERVALS.length) {
          delete progress.reviewSchedule[key];
          progress.problemStatus[key] = 'mastered';
          setPitChecked(true);
        } else {
          entry.stage = nextStage;
          entry.due = addDaysKey(now, REVIEW_INTERVALS[nextStage]);
        }
      } else {
        entry.stage = 0;
        entry.misses = (entry.misses || 0) + 1;
        entry.due = addDaysKey(now, REVIEW_INTERVALS[0]);
        progress.problemStatus[key] = 'stuck';
        setPitChecked(false);
      }
      break;
    }
    case 'node-mastery': {
      const node = visual.graph.layers.flatMap((layer) => layer.nodes).find((item) => item.id === change.nodeId);
      if (!node) throw new Error('知识点未找到。');
      progress.nodeMastery[nodeKey(node)] = change.mastery;
      break;
    }
    case 'add-pitfall': {
      const title = change.title.trim();
      const checkAction = change.checkAction.trim();
      if (!title) throw new Error('请填写薄弱点标题');
      const derived = change.category === 'derived';
      const symptom = derived
        ? '已确认能独立现场推导。'
        : change.category === 'memorize'
          ? '需要隔天复背，结合符号规律巩固。'
          : '';
      const candidate: VisualPitfall = {
        id: 'personal_' + Math.random().toString(36).slice(2, 10),
        title,
        checkAction,
        symptom,
        checked: derived,
        category: change.category as PitfallCategory,
      };
      const key = pitfallKey(candidate);
      delete progress.hiddenPitfalls[key];
      progress.pitfallChecked[key] = derived;
      progress.personalPitfalls.unshift(candidate);
      break;
    }
    case 'check-pitfall': {
      const pit = visual.pitfalls.find((item) => item.id === change.pitfallId);
      if (!pit) throw new Error('薄弱点未找到。');
      progress.pitfallChecked[pitfallKey(pit)] = change.checked;
      break;
    }
    case 'delete-pitfall': {
      const pit = visual.pitfalls.find((item) => item.id === change.pitfallId);
      if (!pit) throw new Error('薄弱点未找到。');
      progress.personalPitfalls = progress.personalPitfalls.filter((item) => item.id !== pit.id);
      progress.hiddenPitfalls[pitfallKey(pit)] = true;
      break;
    }
  }
}

export const staticDemoApi = {
  getAuthSession: async (): Promise<AuthSessionResponse> => ({
    authEnabled: false,
    authenticated: true,
    role: 'admin',
    profile: { id: 'owner', name: '在线试用', isOwner: true },
    profiles: [{ id: 'owner', name: '在线试用', isOwner: true }],
  }),
  unlockWorkbench: async () => staticDemoApi.getAuthSession().then((s) => ({ ...s, ok: true })),
  createLearnerProfile: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  selectLearnerProfile: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  logoutWorkbench: async () => ({ ok: true }),

  getConfig: async (): Promise<ConfigResponse> => ({
    config: {
      courseRoot: '示例课程 · 第四章不定积分（GitHub Pages 在线试用）',
      port: 4178,
      codexModel: '',
      codexEffort: '',
      agyModel: '',
      agyTutorModel: '',
      agyEffort: '',
      aiTransport: 'api',
      codexApiProtocol: 'responses',
      codexApiBaseUrl: '',
      codexApiKeyConfigured: false,
      agyApiProtocol: 'gemini',
      agyApiBaseUrl: '',
      agyApiKeyConfigured: false,
      atriEnabled: false,
      atriStickerStyle: 'off',
      chapterCapstone: true,
      ownerProfileName: '在线试用',
      sitePasscodeConfigured: false,
      adminPasscodeConfigured: false,
      publicGateEnabled: false,
    },
    status: {
      courseExists: true,
      codexReady: false,
      codexBaseUrl: '',
      agyReady: false,
      agyBaseUrl: '',
      atriPersonaReady: false,
      atriStickersReady: false,
      atriStickerCount: 0,
    },
    models: { codex: [], antigravity: [] },
  }),
  updateConfig: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  refreshModels: async () => ({ antigravity: [], codex: [], live: false }),

  getTree: async () => {
    const bundle = await loadBundle();
    return { courseRoot: 'examples/chapter-04', tree: bundle.tree };
  },
  getFileText: async (relPath: string) => {
    const bundle = await loadBundle();
    return { path: relPath, content: bundle.rawTexts[relPath] || '' };
  },
  fileRawUrl: (relPath: string) => `./demo/files/${relPath.replace(/^\/+/, '')}`,
  chapterUploadUrl: (_chapterId: string, filename: string) => `./demo/files/${filename}`,
  clearTutorChat: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  warmupTutor: async () => ({ ok: false, state: 'offline' }),
  getAtriStickerPreview: async () => ({ stickers: [] }),

  getStyleGuide: async () => {
    const bundle = await loadBundle();
    return { content: bundle.styleGuide };
  },
  saveStyleGuide: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },

  listChapters: async () => {
    const bundle = await loadBundle();
    const state = loadState();
    return { chapters: bundle.chapters.map((ch) => toSummary(hydrateChapter(ch, state))) };
  },
  getChapter: async (id: string) => {
    const bundle = await loadBundle();
    const state = loadState();
    const found = bundle.chapters.find((ch) => ch.id === id) || bundle.chapters[0];
    if (!found) throw new Error('未找到对应章节');
    return { chapter: hydrateChapter(found, state) };
  },
  createChapter: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  updateChapter: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  deleteChapter: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  readHistory: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  extractVisual: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  generateExtraDrill: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },

  listLocalTranscripts: async (): Promise<{ localTranscripts: LocalTranscriptSummary[] }> => ({ localTranscripts: [] }),
  readLocalTranscript: async (): Promise<{ transcript: ParsedTranscript }> => {
    throw new Error(ONLINE_ONLY_ERR);
  },

  saveStudyProgress: async (id: string, change: StudyProgressChange) => {
    const bundle = await loadBundle();
    const base = bundle.chapters.find((ch) => ch.id === id);
    if (!base) throw new Error('章节不存在');
    const state = loadState();
    const hydrated = hydrateChapter(base, state);
    if (!hydrated.visual) throw new Error('当前章节没有可更新的练习图谱');
    const progress = state.progressByChapter[id] || emptyProgress();
    applyProgressToVisual(hydrated.visual, progress);
    applyStudyChangeLocal(progress, hydrated.visual, change);
    state.progressByChapter[id] = progress;
    saveState(state);
    return { chapter: hydrateChapter(base, state) };
  },
  saveSectionProgress: async (id: string, sectionProgress: Record<string, SectionProgressStatus>) => {
    const bundle = await loadBundle();
    const base = bundle.chapters.find((ch) => ch.id === id);
    if (!base) throw new Error('章节不存在');
    const state = loadState();
    const prev = state.metaByChapter[id] || { completedAt: null, lastOpenedAt: null, sectionProgress: {}, resumeNote: '' };
    state.metaByChapter[id] = { ...prev, sectionProgress };
    saveState(state);
    return { chapter: hydrateChapter(base, state) };
  },
  getStudyOverview: async (): Promise<StudyOverview> => {
    const bundle = await loadBundle();
    const state = loadState();
    const today = localDateKey();
    const chapters: ChapterOverview[] = [];
    const due: DueReview[] = [];
    let upcoming = 0;
    for (const base of bundle.chapters) {
      const ch = hydrateChapter(base, state);
      const progress = state.progressByChapter[ch.id] || emptyProgress();
      const probs = (ch.visual?.problems || []).filter(isPractice);
      const secVals = Object.values(ch.sectionProgress || {});
      chapters.push({
        id: ch.id,
        title: ch.title,
        unitId: ch.unitId,
        sectionKey: ch.sectionKey,
        kind: ch.kind,
        completedAt: ch.completedAt,
        lastOpenedAt: ch.lastOpenedAt,
        updatedAt: ch.updatedAt,
        resumeNote: ch.resumeNote || '',
        problemTotal: probs.length,
        problemMastered: probs.filter((p) => p.status === 'mastered').length,
        problemStuck: probs.filter((p) => p.status === 'stuck').length,
        sectionSolid: secVals.filter((v) => v === 'solid').length,
        sectionLearning: secVals.filter((v) => v === 'learning').length,
        hasPolished: ch.hasPolished,
      });
      for (const prob of probs) {
        const scheduled = progress.reviewSchedule[problemKey(prob)];
        const entry = scheduled || (prob.status === 'stuck' ? { stage: 0, due: today, misses: 1, lastReviewedAt: null, label: prob.label } : null);
        if (!entry) continue;
        if (entry.due <= today) {
          due.push({
            chapterId: ch.id,
            chapterTitle: ch.title,
            problem: prob,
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
    const opened = chapters.filter((c) => Boolean(c.lastOpenedAt));
    const last =
      (opened.length > 0
        ? opened.slice().sort((a, b) => String(b.lastOpenedAt).localeCompare(String(a.lastOpenedAt)))
        : chapters)[0] || null;
    const continueAction: ContinueAction | null = last
      ? {
          mode: 'continue',
          chapterId: last.id,
          title: last.title,
          sectionKey: last.sectionKey || null,
          resumeNote: last.resumeNote || '',
        }
      : null;
    return { today, chapters, due, upcoming, lastChapterId: last?.id || null, continueAction };
  },
  getUnits: async (): Promise<LearningPathResponse> => {
    const bundle = await loadBundle();
    const state = loadState();
    return buildLearningPath(bundle, state);
  },
  saveUnits: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  updateUnitNote: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  createUnitSection: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  markChapterOpen: async (id: string) => {
    const state = loadState();
    const prev = state.metaByChapter[id] || { completedAt: null, lastOpenedAt: null, sectionProgress: {}, resumeNote: '' };
    const lastOpenedAt = new Date().toISOString();
    state.metaByChapter[id] = { ...prev, lastOpenedAt };
    saveState(state);
    return { ok: true, lastOpenedAt };
  },
  setChapterComplete: async (id: string, completed: boolean) => {
    const bundle = await loadBundle();
    const base = bundle.chapters.find((ch) => ch.id === id);
    if (!base) throw new Error('章节不存在');
    const state = loadState();
    const prev = state.metaByChapter[id] || { completedAt: null, lastOpenedAt: null, sectionProgress: {}, resumeNote: '' };
    state.metaByChapter[id] = { ...prev, completedAt: completed ? new Date().toISOString() : null };
    saveState(state);
    return { chapter: hydrateChapter(base, state) };
  },
  getNextSection: async (id: string): Promise<NextSectionResult> => {
    const bundle = await loadBundle();
    const idx = bundle.chapters.findIndex((c) => c.id === id);
    if (idx !== -1 && idx + 1 < bundle.chapters.length) {
      const next = bundle.chapters[idx + 1];
      return {
        kind: 'chapter',
        unitId: next.unitId || 'unit_4',
        unitTitle: '第四章 不定积分',
        sectionKey: next.sectionKey || null,
        title: next.title,
        chapterId: next.id,
        prefetch: null,
        isLastInUnit: idx + 1 === bundle.chapters.length - 1,
        crossesUnit: false,
        isCapstone: next.kind === 'capstone',
      };
    }
    return { kind: 'end', isLastInUnit: true, crossesUnit: false, currentUnitId: 'unit_4', currentUnitTitle: '第四章 不定积分' };
  },
  getJobs: async (): Promise<JobsState> => ({ active: null, last: null }),
  cancelJob: async () => ({ ok: true }),
  generateUnit: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  verifyUnit: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  generateChapter: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  verifyChapter: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  getExamPool: async () => {
    const bundle = await loadBundle();
    const state = loadState();
    const pool: ExamPoolItem[] = [];
    for (const base of bundle.chapters) {
      const ch = hydrateChapter(base, state);
      for (const prob of (ch.visual?.problems || []).filter(isPractice)) {
        pool.push({ chapterId: ch.id, chapterTitle: ch.title, problem: prob });
      }
    }
    return { pool, results: state.examResults };
  },
  saveExamResult: async (result: Omit<ExamResult, 'id' | 'finishedAt'>) => {
    const state = loadState();
    const full: ExamResult = {
      ...result,
      id: 'exam_' + Date.now().toString(36),
      finishedAt: new Date().toISOString(),
    };
    state.examResults.unshift(full);
    saveState(state);
    return { result: full };
  },
  listLocalBlueprints: async () => ({ files: [] }),
  readLocalBlueprint: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  previewBlueprint: async (): Promise<{ preview: BlueprintPreview }> => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  importBlueprint: async () => {
    throw new Error(ONLINE_ONLY_ERR);
  },
  cancelRun: async () => ({ ok: true }),
};
