import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isBlueprintVisual, parseEmbeddedVisual, readBlueprintDocument } from '../src/utils/blueprintDocument.ts';
import { buildFallbackVisual } from '../src/utils/blueprintFallback.ts';
import { applyStudyChange, freshProgress, migrateLegacyProgress, reconcileVisualProgress, withStudyProgress } from './studyProgress.js';
import {
  assertChapterDeletePath,
  defaultCourseRoot,
  assertInsideRoot,
  childPath,
  getChapterDir,
  getChaptersDir,
  getStyleGuidePath,
  getUserChapterDir,
  getUsersDir,
  normalizeProfileId,
  writeAtomic,
} from './workbenchPaths.js';
export { assertInsideRoot } from './workbenchPaths.js';

export const DEFAULT_STYLE_GUIDE = `# 高数精讲表达风格规范（Antigravity 改写准绳）

## 核心目标
面向 **高等数学（上）的系统学习**，默认以**课本的一个完整小节**为单位（若小节体量过大如 §4.2 换元积分法，按自然大块拆成上/下），在 **100% 保留 Codex 教研框架中的考点、题号、题源（课本/课件/作业/真题）与数学严谨性** 的前提下，把高密度骨架改写成**直觉强、逻辑顺滑、像精装学术讲义一样好读的名师精讲**。

## 讲义「总 — 分 — 总」固定结构（适配工作台左侧窗口，与组件零重复）
严格按以下三段组织所有二级标题（\`##\`），让工作台自动切分为「总览 → 分点 1..N → 总结」：
1. **首段「总」— \`## 总览｜本节全貌与题眼地图\`**：
   - 用 2～3 句话交代本小节在整章的位置与期末复习 考查方式；
   - 给出一张**本节知识点全貌与一眼分流表**（列出接下来 3～5 个核心分点各自看什么特征触发、互相怎么区别）；五类资料坐标会由工作台自动以折叠表呈现在总览底部，正文不必重复罗列冗长页码。
2. **中段「分」— \`## 一、…\` 至 \`## N、…\`（控制在 3～5 个核心分点）**：
   - **不要把示范例题单独拆成一个 \`## 示范例题精讲\` 章节**，而是把最典型的 1 道示范例题直接揉进对应分点里，形成「学完一分点、右侧立刻练一分点」的闭环；
   - 每个分点固定 4 小块：**题眼识别（先给直觉）→ 核心原理/严格条件 → 紧贴本点的示范例题（四段式）→ 本点红线/勘误**。
3. **尾段「总」— \`## 总结｜考场一张纸收束\`**：
   - 工作台会在总结页顶部自动嵌入**交互式知识决策图谱**，底部自动联动右侧**薄弱自查清单**；
   - 因此总结正文只保留最干货的两块：**① 横向易混方法总对比表**（题眼长相 → 最优动作 → 为什么不选别的）与 **② 公式分层清单**（必须硬背 vs 3 秒现场推导），简洁干脆不重复。

## 必须遵守的表达原则
1. **先给直觉，再给严谨公式**：讲新方法或关键技巧前，先用 1～2 句清晰直觉说清“看到什么特征会触发这一步？背后几何或代数的道理是什么？”。
2. **公式清爽、步步落地**：
   - 行内公式用 \`$...$\`，关键推导与独立结论用 \`$$...$$\` 单独成行；
   - 系数、负号、微分（如 $\\mathrm{d}x$）写在实际用到的那一行，不跳步、不省略边界条件。
3. **示范例题四段式结构**：
   - **题眼识别**：一眼锁定决定解法的结构特征；
   - **思路来源**：为什么选这条路而不是别的路；
   - **标准步骤**：清晰分行，关键变形旁附简短批注；
   - **当场自查**：配一个可立即核验的防错动作（求导回代、接点代值、乘回公分母查一次项系数等）。
4. **严禁剧透独立练习题**：如果右侧框架里标明了“独立变式 / 隔天混练（无提示）”，在正文中不要替学生提前剧透解法标签或第一步换元提示，除非用户明确点名让你讲解该题。
5. **学术克制排版**：善用层次分明的小标题、加粗关键词、LaTeX 风格对比表格与引用提示块（\`>\`），少用空洞套话。遇到面积、辅助直角三角形、分段函数、中值几何意义、平面图形微元等直观画面时，内嵌 \`\`\`math-plot 合法 JSON 代码块绘制精确函数与几何示意图（严禁剧透独立练习题）。
`;

export function extractBlueprintVisualBlock(markdown) {
  return typeof markdown === 'string' ? parseEmbeddedVisual(markdown) : null;
}

export function stripBlueprintVisualBlock(markdown) {
  if (!markdown || typeof markdown !== 'string') return '';
  return markdown
    .replace(/^\uFEFF/, '')
    .replace(/(```|~~~)(?:workbench-blueprint|blueprint-json)\s*\r?\n[\s\S]*?\1/gi, '')
    .trim();
}

export function ensureWorkbenchInitialized(courseRoot) {
  const chaptersDir = getChaptersDir(courseRoot);
  fs.mkdirSync(chaptersDir, { recursive: true });

  const stylePath = getStyleGuidePath(courseRoot);
  if (!fs.existsSync(stylePath)) {
    const empty = !fs.readdirSync(chaptersDir, { withFileTypes: true }).some(entry =>
      entry.isDirectory() && /^ch_[a-z0-9_]+$/i.test(entry.name));
    const useExample = process.env.WORKBENCH_SEED === '1' ||
      (process.env.WORKBENCH_SEED !== '0' && path.relative(defaultCourseRoot, courseRoot) === '');
    if (empty && useExample) seedStarterChapter(courseRoot);
    writeAtomic(stylePath, DEFAULT_STYLE_GUIDE);
  }
}

// Load every file before creating the first record. Never copy an author's progress or IDs.
function seedStarterChapter(courseRoot) {
  const lessons = ['4.1', '4.2', '4.3', '4.4', 'review'].map(folder => {
    const read = name => fs.readFileSync(new URL('../examples/chapter-04/' + folder + '/' + name, import.meta.url), 'utf8');
    const visual = JSON.parse(read('visual.json'));
    const review = folder === 'review';
    return {
      unitId: 'unit_4',
      sectionKey: review ? '4.99' : folder,
      kind: review ? 'capstone' : 'section',
      title: visual.sectionTitle,
      subtitle: '示范课 · ' + visual.goalTag,
      blueprint: read('practice.md'),
      // Plain Markdown readers see the PNG. The workbench renders the matching diagram as SVG.
      polished: read('lesson.md').replace(/^!\[[^\]\n]*\]\(figures\/(plot-\d+)\.png\)$/gm, (_, id) =>
        ['\x60\x60\x60math-plot', read('figures/' + id + '.json').trim(), '\x60\x60\x60'].join('\n')),
      visual,
    };
  });
  // Newest first in listChapters. Start a fresh course on the first section.
  for (const lesson of lessons.reverse()) createChapter(courseRoot, lesson);
}

function slugId() {
  return `ch_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function normalizeChapterMeta(meta) {
  return {
    ...meta,
    unitId: typeof meta.unitId === 'string' && meta.unitId.trim() ? meta.unitId.trim() : null,
    sectionKey: typeof meta.sectionKey === 'string' && meta.sectionKey.trim() ? meta.sectionKey.trim() : null,
    kind: meta.kind === 'capstone' ? 'capstone' : 'section',
    completedAt: typeof meta.completedAt === 'string' && meta.completedAt ? meta.completedAt : null,
    lastOpenedAt: typeof meta.lastOpenedAt === 'string' && meta.lastOpenedAt ? meta.lastOpenedAt : null,
    prefetch: meta.prefetch && typeof meta.prefetch === 'object' ? meta.prefetch : null,
    gen: meta.gen && typeof meta.gen === 'object' ? meta.gen : null,
    verify: meta.verify && typeof meta.verify === 'object' ? meta.verify : null,
    resumeNote: meta.resumeNote || '',
    sectionProgress: meta.sectionProgress && typeof meta.sectionProgress === 'object' ? meta.sectionProgress : {},
  };
}

function normalizeSectionProgressMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof key === 'string' && key.length <= 160 && (val === 'todo' || val === 'learning' || val === 'solid')) {
      out[key] = val;
    }
  }
  return out;
}

function normalizeLearnerMeta(raw = {}) {
  return {
    completedAt: typeof raw.completedAt === 'string' && raw.completedAt ? raw.completedAt : null,
    lastOpenedAt: typeof raw.lastOpenedAt === 'string' && raw.lastOpenedAt ? raw.lastOpenedAt : null,
    resumeNote: typeof raw.resumeNote === 'string' ? raw.resumeNote : '',
    sectionProgress: normalizeSectionProgressMap(raw.sectionProgress),
  };
}

function readLearnerMeta(userChapterDir) {
  if (!userChapterDir || !fs.existsSync(userChapterDir)) {
    return normalizeLearnerMeta({});
  }
  const raw = readText(userChapterDir, 'learner_meta.json');
  if (!raw) return normalizeLearnerMeta({});
  try {
    return normalizeLearnerMeta(JSON.parse(raw));
  } catch {
    return normalizeLearnerMeta({});
  }
}

function readUserExtraProblems(userChapterDir) {
  if (!userChapterDir || !fs.existsSync(userChapterDir)) return [];
  const raw = readText(userChapterDir, 'extra_problems.json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p === 'object' && typeof p.statement === 'string') : [];
  } catch {
    return [];
  }
}

function mergeUserExtraProblems(visualBase, extraProblems) {
  if (!extraProblems || extraProblems.length === 0) return visualBase;
  const target = visualBase || emptyVisual('');
  const existingIds = new Set((target.problems || []).map((p) => p.id));
  const merged = [...(target.problems || [])];
  for (const item of extraProblems) {
    if (!existingIds.has(item.id)) {
      existingIds.add(item.id);
      merged.push(item);
    }
  }
  return { ...target, problems: merged };
}

export function listChapters(courseRoot, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  ensureWorkbenchInitialized(courseRoot);
  const chaptersDir = getChaptersDir(courseRoot);
  const dirs = fs.readdirSync(chaptersDir);
  const items = [];
  for (const dir of dirs) {
    try {
      const directory = getChapterDir(courseRoot, dir);
      if (!directory) continue;
      const meta = readMeta(directory, dir);
      if (!meta) continue;
      const bpPath = childPath(directory, 'blueprint.md');
      const polPath = childPath(directory, 'polished.md');
      const visPath = childPath(directory, 'visual.json');
      const bpLen = fs.existsSync(bpPath) ? fs.statSync(bpPath).size : 0;
      const polLen = fs.existsSync(polPath) ? fs.statSync(polPath).size : 0;
      const normalized = normalizeChapterMeta(meta);
      const learnerPatch =
        profileId === 'owner'
          ? {}
          : readLearnerMeta(getUserChapterDir(courseRoot, profileId, dir));
      items.push({
        ...normalized,
        ...learnerPatch,
        hasBlueprint: bpLen > 10,
        hasPolished: polLen > 10,
        hasVisual: fs.existsSync(visPath),
      });
    } catch {
      // skip broken chapter
    }
  }
  items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return items;
}

function readMeta(directory, id) {
  if (!directory) return null;
  const filename = childPath(directory, 'meta.json');
  if (!fs.existsSync(filename)) return null;
  const meta = JSON.parse(fs.readFileSync(filename, 'utf8'));
  return meta?.id === id ? meta : null;
}

function readText(directory, filename) {
  const file = childPath(directory, filename);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function readStoredVisual(directory) {
  const raw = readText(directory, 'visual.json');
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return isBlueprintVisual(value) ? value : null;
  } catch {
    return null;
  }
}

function readProgress(directory) {
  const raw = readText(directory, 'study_progress.json');
  return raw ? freshProgress(JSON.parse(raw)) : freshProgress();
}

function baseVisual(directory, blueprint, title) {
  return readStoredVisual(directory) || extractBlueprintVisualBlock(blueprint) ||
    (blueprint.trim() ? buildFallbackVisual(blueprint, title) : null);
}

function emptyVisual(title) {
  return { sectionTitle: title, graph: { layers: [], edges: [] }, sources: [], problems: [], pitfalls: [] };
}

export function getStoredVisual(courseRoot, id) {
  return readStoredVisual(getChapterDir(courseRoot, id));
}

export function getBaseVisual(courseRoot, id) {
  const directory = getChapterDir(courseRoot, id);
  const meta = readMeta(directory, id);
  return meta ? baseVisual(directory, readText(directory, 'blueprint.md'), meta.title) : null;
}

export function updateStudyProgress(courseRoot, id, change, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const directory = getChapterDir(courseRoot, id);
  const meta = readMeta(directory, id);
  if (!meta) return null;
  const targetDir = profileId === 'owner' ? directory : getUserChapterDir(courseRoot, profileId, id);
  fs.mkdirSync(targetDir, { recursive: true });
  const sharedBase = baseVisual(directory, readText(directory, 'blueprint.md'), meta.title) || emptyVisual(meta.title);
  const base =
    profileId === 'owner'
      ? sharedBase
      : mergeUserExtraProblems(sharedBase, readUserExtraProblems(targetDir));
  const progress = migrateLegacyProgress(readProgress(targetDir), base);
  applyStudyChange(progress, withStudyProgress(base, progress), change);
  writeAtomic(childPath(targetDir, 'study_progress.json'), JSON.stringify(progress, null, 2));
  return getChapter(courseRoot, id, { profileId });
}

export function getChapter(courseRoot, id, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const dir = getChapterDir(courseRoot, id);
  const meta = readMeta(dir, id);
  if (!meta) return null;
  const blueprint = readText(dir, 'blueprint.md');
  const polished = readText(dir, 'polished.md');
  const learnerDir = profileId === 'owner' ? dir : getUserChapterDir(courseRoot, profileId, id);
  const progressPath = learnerDir && fs.existsSync(learnerDir) ? childPath(learnerDir, 'study_progress.json') : '';
  const hasProgress = Boolean(progressPath && fs.existsSync(progressPath));
  const userExtras = profileId === 'owner' ? [] : readUserExtraProblems(learnerDir);
  const visualShared = readStoredVisual(dir) || extractBlueprintVisualBlock(blueprint) ||
    (hasProgress || userExtras.length > 0 ? baseVisual(dir, blueprint, meta.title) || emptyVisual(meta.title) : null);
  const visualWithExtras = userExtras.length > 0 ? mergeUserExtraProblems(visualShared || emptyVisual(meta.title), userExtras) : visualShared;
  const visual = hasProgress ? withStudyProgress(visualWithExtras, readProgress(learnerDir)) : visualWithExtras;

  let tutorMessages = [];
  const chatPath = learnerDir && fs.existsSync(learnerDir) ? childPath(learnerDir, 'tutor_chat.json') : '';
  if (chatPath && fs.existsSync(chatPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(chatPath, 'utf8'));
      if (Array.isArray(parsed)) tutorMessages = parsed;
    } catch {
      tutorMessages = [];
    }
  }

  const historyDir = childPath(dir, 'history');
  let history = [];
  if (fs.existsSync(historyDir)) {
    history = fs
      .readdirSync(historyDir)
      .filter((f) => f.endsWith('.md'))
      .sort()
      .reverse()
      .slice(0, 30);
  }
  const normalizedMeta = normalizeChapterMeta(meta);
  const learnerPatch = profileId === 'owner' ? {} : readLearnerMeta(learnerDir);
  return {
    ...normalizedMeta,
    ...learnerPatch,
    blueprint,
    polished,
    visual,
    tutorMessages,
    history,
    verifyReport: readText(dir, 'verify_report.md'),
  };
}

function validateAttachments(courseRoot, attachments) {
  if (!Array.isArray(attachments)) return [];
  const actualRoot = fs.realpathSync.native(courseRoot);
  const cleaned = [];
  for (const raw of attachments) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw Object.assign(new Error('附件路径无效'), { status: 400 });
    }
    const rel = raw.trim();
    if (path.isAbsolute(rel)) {
      throw Object.assign(new Error('附件必须使用课程目录内的相对路径'), { status: 400 });
    }
    let resolved;
    try {
      resolved = assertInsideRoot(courseRoot, rel);
    } catch (error) {
      throw Object.assign(new Error(error.message), { status: 403 });
    }
    const normalizedRel = path.relative(actualRoot, fs.existsSync(resolved) ? resolved : path.resolve(actualRoot, rel));
    const firstSegment = normalizedRel.split(path.sep)[0]?.toLowerCase();
    if (firstSegment === 'workbench') {
      throw Object.assign(new Error('不能将工作台内部目录作为课程附件'), { status: 403 });
    }
    if (!cleaned.includes(rel)) cleaned.push(rel);
  }
  return cleaned;
}

function deriveVisualFromBlueprint(blueprint, title) {
  if (typeof blueprint !== 'string' || !blueprint.trim()) return null;
  try {
    return readBlueprintDocument(blueprint, title).visual;
  } catch {
    return extractBlueprintVisualBlock(blueprint);
  }
}

export function createChapter(courseRoot, payload = {}) {
  const bpText = payload.blueprint || '';
  const embeddedVisual = payload.visual ?? extractBlueprintVisualBlock(bpText);
  if (embeddedVisual && !isBlueprintVisual(embeddedVisual)) {
    throw Object.assign(new Error('图谱结构不合法'), { status: 400 });
  }
  const id = slugId();
  const dir = getChapterDir(courseRoot, id);
  const attachments = Array.isArray(payload.attachments) ? validateAttachments(courseRoot, payload.attachments) : [];
  fs.mkdirSync(childPath(dir, 'history'), { recursive: true });

  const now = new Date().toISOString();
  const meta = {
    id,
    title: (payload.title || '未命名学习章节').trim(),
    subtitle: (payload.subtitle || '').trim(),
    unitId: typeof payload.unitId === 'string' && payload.unitId.trim() ? payload.unitId.trim() : null,
    sectionKey: typeof payload.sectionKey === 'string' && payload.sectionKey.trim() ? payload.sectionKey.trim() : null,
    kind: payload.kind === 'capstone' ? 'capstone' : 'section',
    completedAt: null,
    lastOpenedAt: null,
    prefetch: null,
    gen: null,
    verify: null,
    attachments,
    resumeNote: '',
    sectionProgress: {},
    createdAt: now,
    updatedAt: now,
  };
  writeAtomic(childPath(dir, 'blueprint.md'), bpText);
  writeAtomic(childPath(dir, 'polished.md'), payload.polished || '');
  if (embeddedVisual) writeAtomic(childPath(dir, 'visual.json'), JSON.stringify(embeddedVisual, null, 2));
  writeAtomic(childPath(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return getChapter(courseRoot, id);
}

export function snapshotVersion(courseRoot, id, kind) {
  const dir = getChapterDir(courseRoot, id);
  if (!readMeta(dir, id)) return;
  const src = childPath(dir, kind === 'blueprint' ? 'blueprint.md' : 'polished.md');
  if (!fs.existsSync(src)) return;
  const content = fs.readFileSync(src, 'utf8');
  if (!content.trim()) return;
  const historyDir = childPath(dir, 'history');
  fs.mkdirSync(historyDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = crypto.randomBytes(2).toString('hex');
  writeAtomic(childPath(historyDir, `${stamp}_${suffix}_${kind}.md`), content);
}

export function updateChapter(courseRoot, id, patch = {}) {
  const dir = getChapterDir(courseRoot, id);
  const meta = readMeta(dir, id);
  if (!meta) return null;
  const metaPath = childPath(dir, 'meta.json');
  const hasExplicitVisual = 'visual' in patch || Boolean(patch.syncVisual && typeof patch.blueprint === 'string');
  const visual = 'visual' in patch
    ? patch.visual
    : patch.syncVisual && typeof patch.blueprint === 'string'
      ? deriveVisualFromBlueprint(patch.blueprint, typeof patch.title === 'string' ? patch.title : meta.title)
      : extractBlueprintVisualBlock(patch.blueprint);
  if (visual !== null && !isBlueprintVisual(visual)) {
    throw Object.assign(new Error('图谱结构不合法，已保留原图谱'), { status: 400 });
  }
  const nextAttachments = Array.isArray(patch.attachments) ? validateAttachments(courseRoot, patch.attachments) : null;
  if (visual || hasExplicitVisual) {
    const oldVisual = readStoredVisual(dir) || extractBlueprintVisualBlock(readText(dir, 'blueprint.md'));
    if (oldVisual) {
      const reconcileOpts = { preserveByProblemId: typeof patch.blueprint !== 'string' };
      const progress = reconcileVisualProgress(readProgress(dir), oldVisual, visual, reconcileOpts);
      writeAtomic(childPath(dir, 'study_progress.json'), JSON.stringify(progress, null, 2));
      const usersDir = getUsersDir(courseRoot);
      if (fs.existsSync(usersDir)) {
        for (const entry of fs.readdirSync(usersDir, { withFileTypes: true })) {
          if (!entry.isDirectory() || !/^u_[a-z0-9]{6,32}$/.test(entry.name)) continue;
          const uChapDir = getUserChapterDir(courseRoot, entry.name, id);
          const uProgFile = uChapDir && fs.existsSync(uChapDir) ? childPath(uChapDir, 'study_progress.json') : '';
          if (uProgFile && fs.existsSync(uProgFile)) {
            const extras = readUserExtraProblems(uChapDir);
            const uOld = mergeUserExtraProblems(oldVisual, extras);
            const uNew = visual ? mergeUserExtraProblems(visual, extras) : visual;
            const uNext = reconcileVisualProgress(readProgress(uChapDir), uOld, uNew, reconcileOpts);
            writeAtomic(uProgFile, JSON.stringify(uNext, null, 2));
          }
        }
      }
    }
  }
  if (typeof patch.title === 'string') meta.title = patch.title.trim() || meta.title;
  if (typeof patch.subtitle === 'string') meta.subtitle = patch.subtitle.trim();
  if ('unitId' in patch) {
    meta.unitId = typeof patch.unitId === 'string' && patch.unitId.trim() ? patch.unitId.trim() : null;
  }
  if ('sectionKey' in patch) {
    meta.sectionKey = typeof patch.sectionKey === 'string' && patch.sectionKey.trim() ? patch.sectionKey.trim() : null;
  }
  if ('completedAt' in patch) {
    meta.completedAt = typeof patch.completedAt === 'string' && patch.completedAt.trim() ? patch.completedAt.trim() : null;
  }
  if ('lastOpenedAt' in patch) {
    meta.lastOpenedAt = typeof patch.lastOpenedAt === 'string' && patch.lastOpenedAt.trim() ? patch.lastOpenedAt.trim() : null;
  }
  if ('prefetch' in patch) {
    meta.prefetch = patch.prefetch && typeof patch.prefetch === 'object' ? patch.prefetch : null;
  }
  if ('gen' in patch) {
    meta.gen = patch.gen && typeof patch.gen === 'object' ? patch.gen : null;
  }
  if ('verify' in patch) {
    meta.verify = patch.verify && typeof patch.verify === 'object' ? patch.verify : null;
  }
  if (nextAttachments) meta.attachments = nextAttachments;
  if ('resumeNote' in patch) meta.resumeNote = typeof patch.resumeNote === 'string' ? patch.resumeNote : '';
  if (patch.sectionProgress && typeof patch.sectionProgress === 'object') {
    meta.sectionProgress = patch.sectionProgress;
  }
  if (patch.touchUpdatedAt !== false) {
    meta.updatedAt = new Date().toISOString();
  }

  if (typeof patch.blueprint === 'string') {
    if (patch.snapshot) snapshotVersion(courseRoot, id, 'blueprint');
    writeAtomic(childPath(dir, 'blueprint.md'), patch.blueprint);
  }
  if (typeof patch.polished === 'string') {
    if (patch.snapshot) snapshotVersion(courseRoot, id, 'polished');
    writeAtomic(childPath(dir, 'polished.md'), patch.polished);
  }
  if (visual || hasExplicitVisual) {
    const visPath = childPath(dir, 'visual.json');
    if (visual) writeAtomic(visPath, JSON.stringify(visual, null, 2));
    else if (fs.existsSync(visPath)) fs.unlinkSync(visPath);
  }
  if (Array.isArray(patch.tutorMessages)) {
    writeAtomic(childPath(dir, 'tutor_chat.json'), JSON.stringify(patch.tutorMessages, null, 2));
  }
  if (typeof patch.verifyReport === 'string') {
    writeAtomic(childPath(dir, 'verify_report.md'), patch.verifyReport);
  }

  writeAtomic(metaPath, JSON.stringify(meta, null, 2));
  return getChapter(courseRoot, id);
}

export function updateLearnerChapterMeta(courseRoot, id, patch = {}, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const dir = getChapterDir(courseRoot, id);
  const meta = readMeta(dir, id);
  if (!meta) return null;

  const allowed = {};
  if ('completedAt' in patch) {
    allowed.completedAt = typeof patch.completedAt === 'string' && patch.completedAt.trim() ? patch.completedAt.trim() : null;
  }
  if ('lastOpenedAt' in patch) {
    allowed.lastOpenedAt = typeof patch.lastOpenedAt === 'string' && patch.lastOpenedAt.trim() ? patch.lastOpenedAt.trim() : null;
  }
  if ('resumeNote' in patch) {
    allowed.resumeNote = typeof patch.resumeNote === 'string' ? patch.resumeNote.slice(0, 240) : '';
  }
  if (patch.sectionProgress && typeof patch.sectionProgress === 'object') {
    allowed.sectionProgress = normalizeSectionProgressMap(patch.sectionProgress);
  }

  if (profileId === 'owner') {
    return updateChapter(courseRoot, id, {
      ...allowed,
      touchUpdatedAt: patch.touchUpdatedAt !== false && ('completedAt' in allowed || 'sectionProgress' in allowed || 'resumeNote' in allowed),
    });
  }

  const userChapDir = getUserChapterDir(courseRoot, profileId, id);
  fs.mkdirSync(userChapDir, { recursive: true });
  const prev = readLearnerMeta(userChapDir);
  const next = normalizeLearnerMeta({ ...prev, ...allowed });
  writeAtomic(childPath(userChapDir, 'learner_meta.json'), JSON.stringify(next, null, 2));
  return getChapter(courseRoot, id, { profileId });
}

export function appendExtraProblems(courseRoot, id, addedProblems, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const dir = getChapterDir(courseRoot, id);
  const meta = readMeta(dir, id);
  if (!meta) return null;
  if (profileId === 'owner') {
    const base = getBaseVisual(courseRoot, id) || emptyVisual(meta.title);
    return updateChapter(courseRoot, id, {
      visual: { ...base, problems: [...(base.problems || []), ...addedProblems] },
    });
  }
  const userChapDir = getUserChapterDir(courseRoot, profileId, id);
  fs.mkdirSync(userChapDir, { recursive: true });
  const existing = readUserExtraProblems(userChapDir);
  writeAtomic(childPath(userChapDir, 'extra_problems.json'), JSON.stringify([...existing, ...addedProblems], null, 2));
  return getChapter(courseRoot, id, { profileId });
}

export function appendTutorMessage(courseRoot, id, message, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const chapter = getChapter(courseRoot, id, { profileId });
  if (!chapter) return null;
  const entry = {
    id: message.id || `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    role: message.role === 'assistant' ? 'assistant' : 'user',
    text: String(message.text || ''),
    quote: message.quote ? String(message.quote) : undefined,
    problemId: message.problemId ? String(message.problemId) : undefined,
    problemLabel: message.problemLabel ? String(message.problemLabel) : undefined,
    images: Array.isArray(message.images) ? message.images.filter(Boolean) : undefined,
    createdAt: message.createdAt || new Date().toISOString(),
  };
  const next = [...(chapter.tutorMessages || []), entry];
  if (profileId === 'owner') {
    return updateChapter(courseRoot, id, { tutorMessages: next });
  }
  const userChapDir = getUserChapterDir(courseRoot, profileId, id);
  fs.mkdirSync(userChapDir, { recursive: true });
  writeAtomic(childPath(userChapDir, 'tutor_chat.json'), JSON.stringify(next, null, 2));
  return getChapter(courseRoot, id, { profileId });
}

export function clearTutorChat(courseRoot, id, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  if (profileId === 'owner') {
    return updateChapter(courseRoot, id, {
      tutorMessages: [],
    });
  }
  const dir = getChapterDir(courseRoot, id);
  if (!readMeta(dir, id)) return null;
  const userChapDir = getUserChapterDir(courseRoot, profileId, id);
  fs.mkdirSync(userChapDir, { recursive: true });
  writeAtomic(childPath(userChapDir, 'tutor_chat.json'), JSON.stringify([], null, 2));
  return getChapter(courseRoot, id, { profileId });
}

export function saveChapterUpload(courseRoot, id, { dataUrl, filename = 'handwriting.png' }, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  if (typeof dataUrl !== 'string') {
    throw new Error('无效的图片数据');
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error('仅支持 PNG / JPG / WEBP / GIF 格式的图片');
  }
  const extRaw = match[1].toLowerCase();
  const ext = extRaw === 'jpeg' ? 'jpg' : extRaw;
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buf.length > 10 * 1024 * 1024) {
    throw new Error('单张图片不能超过 10MB');
  }

  const chapterDir = getChapterDir(courseRoot, id);
  if (!readMeta(chapterDir, id)) throw new Error('chapter not found');
  const targetChapterDir = profileId === 'owner' ? chapterDir : getUserChapterDir(courseRoot, profileId, id);
  fs.mkdirSync(targetChapterDir, { recursive: true });
  const uploadsDir = childPath(targetChapterDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const baseClean = path
    .basename(String(filename || 'handwriting'), path.extname(String(filename || '')))
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_')
    .slice(0, 32) || 'handwriting';
  const savedName = `${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}_${baseClean}.${ext}`;
  const absPath = childPath(uploadsDir, savedName);
  writeAtomic(absPath, buf);
  return { filename: savedName, absPath };
}

function getChapterFile(courseRoot, id, subdir, filename, ext, baseDirOverride = null) {
  const dir = getChapterDir(courseRoot, id);
  if (!readMeta(dir, id) || typeof filename !== 'string' || !ext.test(filename)) return null;
  const targetBase = baseDirOverride || dir;
  if (!fs.existsSync(targetBase)) return null;
  const subdirPath = childPath(targetBase, subdir);
  if (!fs.existsSync(subdirPath)) return null;
  const file = childPath(subdirPath, filename);
  return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

export function getChapterUploadPath(courseRoot, id, filename, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const baseDir = profileId === 'owner' ? null : getUserChapterDir(courseRoot, profileId, id);
  return getChapterFile(courseRoot, id, 'uploads', filename, /^[\w\u4e00-\u9fa5-]+\.(png|jpg|webp|gif)$/i, baseDir);
}

export function readHistorySnapshot(courseRoot, id, filename) {
  const file = getChapterFile(courseRoot, id, 'history', filename, /^[\w-]+\.md$/i);
  return file ? fs.readFileSync(file, 'utf8') : null;
}

export function deleteChapter(courseRoot, id) {
  const dir = getChapterDir(courseRoot, id);
  if (!readMeta(dir, id)) return false;
  assertChapterDeletePath(courseRoot, dir);
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

export function readStyleGuide(courseRoot) {
  ensureWorkbenchInitialized(courseRoot);
  return fs.readFileSync(getStyleGuidePath(courseRoot), 'utf8');
}

export function writeStyleGuide(courseRoot, content) {
  ensureWorkbenchInitialized(courseRoot);
  writeAtomic(getStyleGuidePath(courseRoot), content);
  return content;
}

const IGNORED_DIRS = new Set(['node_modules', '.git', '__pycache__', 'workbench']);

function classifyFile(name) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.ppt' || ext === '.pptx') return 'ppt';
  if (ext === '.md' || ext === '.txt') return 'md';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'].includes(ext)) return 'image';
  if (ext === '.json') return 'json';
  return 'other';
}

export function buildCourseTree(courseRoot, { showTmp = false, maxDepth = 4 } = {}) {
  if (!fs.existsSync(courseRoot)) return [];

  function walk(absDir, relBase, depth) {
    if (depth > maxDepth) return [];
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs = [];
    const files = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (!showTmp && depth === 0 && entry.name.toLowerCase() === 'tmp') continue;
        const nextRel = relBase ? `${relBase}/${entry.name}` : entry.name;
        const children = walk(path.join(absDir, entry.name), nextRel, depth + 1);
        dirs.push({
          name: entry.name,
          path: nextRel,
          isDir: true,
          children,
        });
      } else {
        const nextRel = relBase ? `${relBase}/${entry.name}` : entry.name;
        let size = 0;
        try {
          size = fs.statSync(path.join(absDir, entry.name)).size;
        } catch {
          // ignore
        }
        files.push({
          name: entry.name,
          path: nextRel,
          isDir: false,
          kind: classifyFile(entry.name),
          size,
        });
      }
    }

    dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    return [...dirs, ...files];
  }

  return walk(courseRoot, '', 0);
}
