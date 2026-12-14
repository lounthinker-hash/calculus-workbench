import fs from 'node:fs';
import {
  createChapter,
  ensureWorkbenchInitialized,
  getChapter,
  listChapters,
  updateChapter,
} from './storage.js';
import { isOutsideCoursePlan, coursePlanSections } from './courseScope.js';
import { childPath, getWorkbenchDir, normalizeProfileId, writeAtomic } from './workbenchPaths.js';

export const DEFAULT_UNITS = [
  {
    id: 'unit_1',
    title: '第一章 函数与极限',
    order: 1,
    plan: [
      { key: '1.1', title: '映射与函数' },
      { key: '1.2', title: '数列的极限' },
      { key: '1.3', title: '函数的极限' },
      { key: '1.4', title: '无穷小与无穷大' },
      { key: '1.5', title: '极限运算法则' },
      { key: '1.6', title: '极限存在准则 两个重要极限' },
      { key: '1.7', title: '无穷小的比较' },
      { key: '1.8', title: '函数的连续性与间断点' },
      { key: '1.9', title: '连续函数的运算与初等函数的连续性' },
      { key: '1.10', title: '闭区间上连续函数的性质' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
  {
    id: 'unit_2',
    title: '第二章 导数与微分',
    order: 2,
    plan: [
      { key: '2.1', title: '导数概念' },
      { key: '2.2', title: '函数的求导法则' },
      { key: '2.3', title: '高阶导数' },
      { key: '2.4', title: '隐函数及由参数方程所确定的函数的导数 相关变化率' },
      { key: '2.5', title: '函数的微分' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
  {
    id: 'unit_3',
    title: '第三章 微分中值定理与导数的应用',
    order: 3,
    plan: [
      { key: '3.1', title: '微分中值定理' },
      { key: '3.2', title: '洛必达法则' },
      { key: '3.3', title: '泰勒公式' },
      { key: '3.4', title: '函数的单调性与曲线的凹凸性' },
      { key: '3.5', title: '函数的极值与最大值最小值' },
      { key: '3.6', title: '函数图形的描绘' },
      { key: '3.7', title: '曲率' },
      { key: '3.8', title: '方程的近似解' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
  {
    id: 'unit_4',
    title: '第四章 不定积分',
    order: 4,
    plan: [
      { key: '4.1', title: '不定积分的概念与性质' },
      { key: '4.2', title: '换元积分法' },
      { key: '4.3', title: '分部积分法' },
      { key: '4.4', title: '有理函数的积分' },
      { key: '4.5', title: '积分表的使用' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
  {
    id: 'unit_5',
    title: '第五章 定积分',
    order: 5,
    plan: [
      { key: '5.1', title: '定积分的概念与性质' },
      { key: '5.2', title: '微积分基本公式' },
      { key: '5.3', title: '定积分的换元法和分部积分法' },
      { key: '5.4', title: '反常积分' },
      { key: '5.5', title: '反常积分的审敛法 Γ 函数' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
  {
    id: 'unit_6',
    title: '第六章 定积分的应用',
    order: 6,
    plan: [
      { key: '6.1', title: '定积分的元素法' },
      { key: '6.2', title: '定积分在几何学上的应用' },
      { key: '6.3', title: '定积分在物理学上的应用' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
  {
    id: 'unit_7',
    title: '第七章 微分方程',
    order: 7,
    plan: [
      { key: '7.1', title: '微分方程的基本概念' },
      { key: '7.2', title: '可分离变量的微分方程' },
      { key: '7.3', title: '齐次方程' },
      { key: '7.4', title: '一阶线性微分方程' },
      { key: '7.5', title: '可降阶的高阶微分方程' },
      { key: '7.6', title: '高阶线性微分方程' },
      { key: '7.7', title: '常系数齐次线性微分方程' },
      { key: '7.8', title: '常系数非齐次线性微分方程' },
      { key: '7.9', title: '欧拉方程' },
      { key: '7.10', title: '常系数线性微分方程组解法举例' },
    ],
    overviewNote: '',
    capstoneChapterId: null,
  },
];

function cloneDefaultUnits() {
  return DEFAULT_UNITS.map((u) => ({
    ...u,
    plan: u.plan.map((item) => ({ ...item })),
  }));
}

function unitsPath(courseRoot) {
  return childPath(getWorkbenchDir(courseRoot), 'units.json');
}

function normalizeUnits(raw) {
  if (!Array.isArray(raw)) {
    throw Object.assign(new Error('章节清单必须是数组'), { status: 400 });
  }
  const seenUnitIds = new Set();
  const cleaned = [];
  for (let idx = 0; idx < raw.length; idx += 1) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') {
      throw Object.assign(new Error(`第 ${idx + 1} 章格式无效`), { status: 400 });
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const order = Number(item.order);
    if (!id || !/^[a-z0-9_-]{1,64}$/i.test(id)) {
      throw Object.assign(new Error(`章节 id 无效：${id || '(空)'}`), { status: 400 });
    }
    if (seenUnitIds.has(id)) {
      throw Object.assign(new Error(`章节 id 重复：${id}`), { status: 400 });
    }
    seenUnitIds.add(id);
    if (!title || title.length > 120) {
      throw Object.assign(new Error(`章节标题无效：${id}`), { status: 400 });
    }
    if (!Number.isFinite(order)) {
      throw Object.assign(new Error(`章节排序 order 无效：${id}`), { status: 400 });
    }
    if (!Array.isArray(item.plan)) {
      throw Object.assign(new Error(`章节 ${title} 缺少 plan 数组`), { status: 400 });
    }
    const seenKeys = new Set();
    const plan = [];
    for (const p of item.plan) {
      if (!p || typeof p !== 'object') {
        throw Object.assign(new Error(`章节 ${title} 的小节计划项格式无效`), { status: 400 });
      }
      const key = typeof p.key === 'string' ? p.key.trim() : '';
      const pTitle = typeof p.title === 'string' ? p.title.trim() : '';
      if (!key || key.length > 32 || seenKeys.has(key)) {
        throw Object.assign(new Error(`章节 ${title} 的小节编号无效或重复：${key || '(空)'}`), { status: 400 });
      }
      if (!pTitle || pTitle.length > 160) {
        throw Object.assign(new Error(`章节 ${title} 的小节标题无效：${key}`), { status: 400 });
      }
      seenKeys.add(key);
      plan.push({ key, title: pTitle });
    }
    cleaned.push({
      id,
      title,
      order,
      plan,
      overviewNote: typeof item.overviewNote === 'string' ? item.overviewNote : '',
      capstoneChapterId:
        typeof item.capstoneChapterId === 'string' && item.capstoneChapterId.trim()
          ? item.capstoneChapterId.trim()
          : null,
    });
  }
  cleaned.sort((a, b) => a.order - b.order);
  return cleaned;
}

export function readUnits(courseRoot) {
  ensureWorkbenchInitialized(courseRoot);
  const file = unitsPath(courseRoot);
  if (!fs.existsSync(file)) {
    const seeded = cloneDefaultUnits();
    const demo = listChapters(courseRoot).filter(ch =>
      ch.unitId === 'unit_4' && ch.subtitle?.startsWith('示范课 · '));
    if (demo.length) {
      const item = seeded.find(u => u.id === 'unit_4');
      item.overviewNote = fs.readFileSync(new URL('../examples/chapter-04/overview.md', import.meta.url), 'utf8');
      item.capstoneChapterId = demo.find(ch => ch.kind === 'capstone')?.id ?? null;
    }
    writeAtomic(file, JSON.stringify(seeded, null, 2));
    return seeded;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeUnits(parsed);
  } catch {
    return cloneDefaultUnits();
  }
}

export function writeUnits(courseRoot, units) {
  ensureWorkbenchInitialized(courseRoot);
  const cleaned = normalizeUnits(units);
  writeAtomic(unitsPath(courseRoot), JSON.stringify(cleaned, null, 2));
  return cleaned;
}

export function parseSectionKey(title) {
  if (typeof title !== 'string') return null;
  const text = title.trim();
  if (!text) return null;

  // Match §4.3, § 4.2-a, 第4.3节, 第 4.2-b 节, or leading 4.3 / 4.10 / 4.2-a
  const patterns = [
    /§\s*(\d{1,2}\.\d{1,2}(?:-[a-z0-9]+)?)/i,
    /第\s*(\d{1,2}\.\d{1,2}(?:-[a-z0-9]+)?)\s*节/i,
    /^(\d{1,2}\.\d{1,2}(?:-[a-z0-9]+)?)(?=[\s、.．:：·｜|（(—–-]|$)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const normalized = m[1].toLowerCase();
      const major = Number(normalized.split('.')[0]);
      if (major >= 1 && major <= 20) return normalized;
    }
  }
  return null;
}

function splitSectionKeyParts(key) {
  if (typeof key !== 'string' || !key.trim()) return null;
  const clean = key.trim().toLowerCase();
  const m = clean.match(/^(\d+(?:\.\d+)*)(?:-([a-z0-9]+))?$/);
  if (!m) return { nums: [], suffix: clean };
  return {
    nums: m[1].split('.').map((n) => Number(n)),
    suffix: m[2] || '',
  };
}

export function compareSectionKey(a, b) {
  const pa = splitSectionKeyParts(a);
  const pb = splitSectionKeyParts(b);
  if (!pa && !pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  const len = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < len; i += 1) {
    const na = pa.nums[i];
    const nb = pb.nums[i];
    if (na === undefined && nb === undefined) break;
    if (na === undefined) return -1;
    if (nb === undefined) return 1;
    if (na !== nb) return na - nb;
  }
  return pa.suffix.localeCompare(pb.suffix);
}

export function matchUnitForSectionKey(units, sectionKey) {
  if (!sectionKey || !Array.isArray(units)) return null;
  const baseKey = String(sectionKey).split('-')[0];
  const exactPlan = units.find((u) => u.plan.some((p) => p.key === sectionKey || p.key === baseKey));
  if (exactPlan) return exactPlan.id;
  const major = Number(baseKey.split('.')[0]);
  if (Number.isFinite(major)) {
    const byOrder = units.find((u) => u.order === major);
    if (byOrder) return byOrder.id;
  }
  return null;
}

export function migrateChapters(courseRoot) {
  const units = readUnits(courseRoot);
  const chapters = listChapters(courseRoot);
  let migrated = 0;
  for (const ch of chapters) {
    const patch = {};
    let nextKey = ch.sectionKey || null;
    if (!nextKey) {
      const parsed = parseSectionKey(ch.title);
      if (parsed) {
        nextKey = parsed;
        patch.sectionKey = parsed;
      }
    }
    if (!ch.unitId && nextKey) {
      const matched = matchUnitForSectionKey(units, nextKey);
      if (matched) patch.unitId = matched;
    }
    if (Object.keys(patch).length > 0) {
      updateChapter(courseRoot, ch.id, { ...patch, touchUpdatedAt: false });
      migrated += 1;
    }
  }
  return { units, migrated };
}

function buildChapterPathItem(courseRoot, summary, profileId = 'owner') {
  const detail = getChapter(courseRoot, summary.id, { profileId });
  const problems = (detail?.visual?.problems || []).filter(
    (p) => p.tier !== 'demo' && Boolean(p.statement?.trim())
  );
  const secVals = Object.values(detail?.sectionProgress || {});
  return {
    type: 'chapter',
    chapterId: summary.id,
    unitId: summary.unitId || null,
    sectionKey: summary.sectionKey || null,
    kind: summary.kind || 'section',
    title: summary.title,
    subtitle: summary.subtitle || '',
    completedAt: summary.completedAt || null,
    lastOpenedAt: summary.lastOpenedAt || null,
    updatedAt: summary.updatedAt,
    prefetch: summary.prefetch || null,
    gen: summary.gen || null,
    verify: summary.verify || null,
    hasBlueprint: Boolean(summary.hasBlueprint),
    hasPolished: Boolean(summary.hasPolished),
    hasVisual: Boolean(summary.hasVisual),
    attachmentsCount: Array.isArray(summary.attachments) ? summary.attachments.length : 0,
    problemTotal: problems.length,
    problemMastered: problems.filter((p) => p.status === 'mastered').length,
    problemStuck: problems.filter((p) => p.status === 'stuck').length,
    sectionSolid: secVals.filter((v) => v === 'solid').length,
    sectionLearning: secVals.filter((v) => v === 'learning').length,
  };
}

export function getLearningPath(courseRoot, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const units = readUnits(courseRoot);
  const summaries = listChapters(courseRoot, { profileId });
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const chaptersByUnit = new Map(units.map((u) => [u.id, []]));
  const unassigned = [];

  for (const summary of summaries) {
    const item = buildChapterPathItem(courseRoot, summary, profileId);
    if (item.unitId && unitMap.has(item.unitId)) {
      chaptersByUnit.get(item.unitId).push(item);
    } else {
      unassigned.push(item);
    }
  }

  const groupedUnits = units.map((unit) => {
    const unitChapters = chaptersByUnit.get(unit.id) || [];
    const capstones = unitChapters.filter(
      (c) => c.kind === 'capstone' || (unit.capstoneChapterId && c.chapterId === unit.capstoneChapterId)
    );
    const capstone = capstones[0] || null;
    const capstoneId = capstone?.chapterId || null;
    const regularChapters = unitChapters.filter((c) => c.chapterId !== capstoneId);

    const sections = regularChapters.map((c) => ({ ...c, elective: isOutsideCoursePlan(c.sectionKey) }));
    const coveredKeys = new Set();
    for (const ch of regularChapters) {
      if (!ch.sectionKey) continue;
      coveredKeys.add(ch.sectionKey);
      const baseKey = ch.sectionKey.split('-')[0];
      if (baseKey) coveredKeys.add(baseKey);
    }

    for (const planItem of coursePlanSections(unit.plan)) {
      if (coveredKeys.has(planItem.key)) continue;
      sections.push({
        type: 'plan',
        unitId: unit.id,
        sectionKey: planItem.key,
        planTitle: planItem.title,
        title: `§${planItem.key} ${planItem.title}`,
      });
    }

    sections.sort((a, b) => {
      const cmp = compareSectionKey(a.sectionKey, b.sectionKey);
      if (cmp !== 0) return cmp;
      return (a.title || '').localeCompare(b.title || '');
    });

    // Electives the learner already created stay visible but never count towards progress.
    const counted = coursePlanSections(regularChapters);
    const completedCount = counted.filter((c) => Boolean(c.completedAt)).length;
    const plannedCount = coursePlanSections(sections).length;
    const generatedCount = counted.filter((c) => c.hasPolished).length;
    const verifiedCount = counted.filter((c) => c.verify?.state === 'done').length;

    return {
      id: unit.id,
      title: unit.title,
      order: unit.order,
      overviewNote: unit.overviewNote || '',
      capstoneChapterId: unit.capstoneChapterId || capstoneId || null,
      completedCount,
      plannedCount,
      generatedCount,
      verifiedCount,
      sections,
      capstone,
    };
  });

  unassigned.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  return {
    units: groupedUnits,
    unassigned,
  };
}

export function ensureSectionChapter(courseRoot, unitId, key) {
  const units = readUnits(courseRoot);
  const unit = units.find((u) => u.id === unitId);
  if (!unit) {
    throw Object.assign(new Error('未找到对应的章'), { status: 404 });
  }
  const cleanKey = typeof key === 'string' ? key.trim() : '';
  const planItem = unit.plan.find((p) => p.key === cleanKey);
  if (!planItem) {
    throw Object.assign(new Error(`本章计划中未找到小节 ${cleanKey || '(空)'}`), { status: 400 });
  }

  const existing = listChapters(courseRoot).find(
    (ch) => ch.unitId === unit.id && ch.sectionKey === planItem.key && ch.kind !== 'capstone'
  );
  if (existing) {
    return { chapter: getChapter(courseRoot, existing.id), created: false };
  }

  const created = createChapter(courseRoot, {
    title: `§${planItem.key} ${planItem.title}`,
    subtitle: `${unit.title} · 期末复习`,
    unitId: unit.id,
    sectionKey: planItem.key,
    kind: 'section',
  });
  return { chapter: created, created: true };
}

export function findNextSection(courseRoot, chapterId, options = {}) {
  const profileId = normalizeProfileId(options?.profileId);
  const pathData = getLearningPath(courseRoot, { profileId });
  const firstOfUnitAfter = (ui, currentUnit) => {
    for (let nextUi = ui + 1; nextUi < pathData.units.length; nextUi += 1) {
      const nextUnit = pathData.units[nextUi];
      const first = coursePlanSections(nextUnit.sections)[0];
      if (!first) continue;
      const common = {
        unitId: nextUnit.id,
        unitTitle: nextUnit.title,
        sectionKey: first.sectionKey,
        title: first.title,
        isLastInUnit: true,
        crossesUnit: true,
        currentUnitId: currentUnit.id,
        currentUnitTitle: currentUnit.title,
      };
      if (first.type === 'chapter') {
        return { kind: 'chapter', ...common, chapterId: first.chapterId, prefetch: first.prefetch || null };
      }
      return { kind: 'plan', ...common, planItem: { key: first.sectionKey, title: first.planTitle } };
    }
    return {
      kind: 'end',
      isLastInUnit: true,
      crossesUnit: false,
      currentUnitId: currentUnit.id,
      currentUnitTitle: currentUnit.title,
    };
  };

  for (let ui = 0; ui < pathData.units.length; ui += 1) {
    const unit = pathData.units[ui];
    // The chapter capstone (本章综合) comes after the last section; after it, move on to the next chapter.
    if (unit.capstone && unit.capstone.chapterId === chapterId) {
      return firstOfUnitAfter(ui, unit);
    }
    const idx = unit.sections.findIndex((s) => s.type === 'chapter' && s.chapterId === chapterId);
    if (idx === -1) continue;

    const next = coursePlanSections(unit.sections.slice(idx + 1))[0];
    if (next) {
      if (next.type === 'chapter') {
        return {
          kind: 'chapter',
          unitId: unit.id,
          unitTitle: unit.title,
          sectionKey: next.sectionKey,
          title: next.title,
          chapterId: next.chapterId,
          prefetch: next.prefetch || null,
          isLastInUnit: false,
          crossesUnit: false,
        };
      }
      return {
        kind: 'plan',
        unitId: unit.id,
        unitTitle: unit.title,
        sectionKey: next.sectionKey,
        title: next.title,
        planItem: { key: next.sectionKey, title: next.planTitle },
        isLastInUnit: false,
        crossesUnit: false,
      };
    }

    if (unit.capstone) {
      return {
        kind: 'chapter',
        unitId: unit.id,
        unitTitle: unit.title,
        sectionKey: unit.capstone.sectionKey,
        title: unit.capstone.title,
        chapterId: unit.capstone.chapterId,
        prefetch: null,
        isLastInUnit: false,
        crossesUnit: false,
        isCapstone: true,
      };
    }

    // Current section is the last in this unit -> look for first section in subsequent units.
    return firstOfUnitAfter(ui, unit);
  }

  return {
    kind: 'none',
    isLastInUnit: false,
    crossesUnit: false,
  };
}
