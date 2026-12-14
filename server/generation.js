// Prompt builders for the two-step material pipeline: 生成 (whole chapter) and 校验.
import { VISUAL_SCHEMA_GUIDE } from './codexRunner.js';
import { stripBlueprintVisualBlock } from './storage.js';
import { TEXTBOOK_NAME, textbookSourceRules } from './textbook.js';
import { coursePlanSections } from './courseScope.js';

export { TEXTBOOK_NAME, textbookSourceRules };
const COURSE_GOAL = '高等数学（上）系统学习与复习';

function sectionListText(unit) {
  return coursePlanSections(unit?.plan).map((p) => `- §${p.key} ${p.title}`).join('\n');
}

/** Step 0 of 生成: one chapter-level plan so sections connect and do not repeat each other. */
export function buildChapterOutlinePrompt({ unit, courseRoot }) {
  return [
    '你现在担任双引擎学习工作台中的【Codex 整章备课总控】。',
    `课程：${COURSE_GOAL}。`,
    `本次为「${unit.title}」整章备课，本章小节如下：`,
    sectionListText(unit),
    '',
    textbookSourceRules(courseRoot, unit, null, 'overview'),
    '',
    '【输出要求（Markdown，总长不超过 1800 字，不要输出 JSON）】',
    '## 本章导读',
    '300～500 字：这一章在解决什么问题、各节之间怎么衔接（前一节为后一节铺了什么）、期末一般怎么考（选填/计算/证明各考什么）。',
    '## 分节备课分配',
    '用表格逐节列出：小节 | 3～5 个核心分点 | 必讲的教材定义/定理/例题题型 | 期末常见考法 | 与前后节的衔接、哪些内容留给哪一节讲（避免重复）。',
    '## 本章易混点',
    '3～6 条跨小节的易混方法或概念，每条一句话说清「看什么特征 → 用什么」。',
  ].join('\n');
}

/** 生成 · step A (Codex): blueprint + workbench JSON for one section, anchored to the textbook. */
export function buildSectionGeneratePrompt({ unit, chapter, courseRoot, outline = '', prevTitle = '', nextTitle = '' }) {
  return [
    '你现在担任双引擎学习工作台中的【Codex 教研与选题引擎】。',
    `课程：${COURSE_GOAL}。`,
    `所属章：${unit?.title || '（未归章）'}`,
    `当前小节：${chapter.title}`,
    prevTitle ? `上一节：${prevTitle}` : '',
    nextTitle ? `下一节：${nextTitle}` : '',
    '',
    textbookSourceRules(courseRoot, unit, chapter, 'section'),
    outline.trim()
      ? `\n【本章整章备课分配（严格按其中分给本节的内容来写，不要抢讲其他节的内容）】\n${outline.trim().slice(0, 6000)}`
      : '',
    '',
    '【输出格式（一个小节 · 总—分—总 3～5 个核心分点 + 少而精 5～7 题）】',
    '1. 前半部分用高信息密度 Markdown + LaTeX，按「本节全貌与教材坐标 → 3～5 个核心分点（每个分点：教材定义/定理原文要点与条件 → 直觉解释 → 配 1 道教材同型示范例题完整解答）→ 横向易混对比与公式分层（硬背 vs 现场推）→ 选填概念陷阱与边界条件红线」输出；',
    '2. 结尾务必附带一个 ```workbench-blueprint ... ``` 代码块，严格输出合法 JSON（LaTeX 反斜杠双写转义，如 \\\\int）。题单少而精：**总计 5～7 题，示范例题留在正文，不写进 JSON problems**：',
    '   - `tier: "warmup"`（上手试手 2～3 题）：每个分点最多 1 道最干净的教材习题同型题；',
    '   - `tier: "challenge"`（进阶拔高 3～4 题）：固定包含 1 道选填概念/反例辨析 + 1 道「长得像但应该用更简单方法」的防惯性题 + 1～2 道教材习题中较难的同型题；',
    '   - 每题填好 `sectionHint`（所属分点关键词）、`source`（原题或改编坐标，自拟题写「自拟」）、`hint`（最小 1 步提示）、`keySteps`（关键步骤与最终答案，务必自己演算核对一遍）；题面与标题绝不剧透解法；',
    '   - `sources` 列实际采用的资料和坐标：教材用「课本」，配套课件用「课件」，练习集用「作业」，往年卷用「期末真题」，KIRA 或视频用「讲义资料」并注明篇别或 BV 与时间；',
    VISUAL_SCHEMA_GUIDE,
  ]
    .filter((line) => line !== '')
    .join('\n');
}

export const DEFAULT_LECTURE_INSTRUCTION =
  '请严格保留右侧 Codex 教研骨架的全部知识点、公式、教材坐标与示范例题，按表达风格规范重写为通俗透彻、排版清晰的名师精讲讲义。';

export const CAPSTONE_LECTURE_INSTRUCTION =
  '请基于右侧本章综合骨架，把左侧写成高密度实战型的「本章综合 总—分—总」讲义：不重讲基础定义，专注本章题型的一眼分流、跨节方法串联、提速技巧与期末选填陷阱。';

/** 生成 · step B (Antigravity): readable lecture written from the Codex blueprint. */
export function buildAntigravityPrompt({ unit, chapter, instruction, styleGuide, mode, courseRoot }) {
  const attachList =
    chapter.attachments?.length > 0
      ? chapter.attachments.map((p) => `- ${p}`).join('\n')
      : `（无额外附件，以右侧 Codex 教研框架为准；内容以${TEXTBOOK_NAME}为准）`;

  const currentPolished =
    mode === 'refine' && chapter.polished?.trim()
      ? `\n\n【你上一版已写出的精讲内容（请基于用户的新反馈继续优化改进）】\n${chapter.polished.slice(0, 14000)}`
      : '';

  const lectureVisual = chapter.visual && {
    ...chapter.visual,
    problems: chapter.visual.problems?.map(({ id, label, source, statement, tier }) => ({
      id, label, source, statement, tier,
    })),
  };
  const visualContext = lectureVisual
    ? `\n\n【右侧结构化知识图谱与选题 JSON（含掌握度与避坑点）】\n${JSON.stringify(lectureVisual, null, 2).slice(0, 8000)}`
    : '';

  return [
    '你现在担任双引擎学习工作台中的【Antigravity 名师精讲与表达优化引擎】。',
    '你的任务是：基于右侧 Codex 提供的严谨【教研骨架、知识图谱与选题】，在不遗漏任何考点、不篡改任何教材坐标/数学条件的前提下，用极其通俗、有几何与逻辑直觉、像精装学术讲义一样清爽的排版写出高质量精讲内容。',
    textbookSourceRules(courseRoot, unit, chapter, chapter.kind === 'capstone' ? 'capstone' : 'lecture'),
    '',
    '【表达风格规范（务必遵守）】',
    styleGuide,
    '',
    `【当前章节】${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
    '【随请求提供的关联参考资料】',
    attachList,
    '',
    '【Codex 教研骨架原文（必须忠实保留全部核心考点与教材坐标）】',
    stripBlueprintVisualBlock(chapter.blueprint || '') || '（暂无原文骨架，请结合结构化图谱与用户指令编写）',
    visualContext,
    currentPolished,
    '',
    '【输出要求】',
    '- 直接输出完整的精讲 Markdown 正文，不要在开头或结尾加“好的，我已经为你改写如下”等寒暄；',
    '- 严格按「总 — 分 — 总」组织二级标题：首节固定以 `## 总览｜…` 开篇（交代目标与 3～5 分点一眼分流表），中间为 `## 一、…` 至 `## N、…`（3～5 个核心分点，把示范例题揉进对应分点内，绝不单独拆出 `## 示范例题精讲`），尾节固定以 `## 总结｜…` 收束（只写精炼的「横向易混方法总对比表」与「硬背 vs 3秒推导公式分层」；交互式知识决策图谱与红线自查清单由工作台在总结页自动嵌合，正文不再重复罗列）；',
    '- 所有数学公式严格使用 LaTeX：行内 `$...$`，独立成行 `$$...$$`；',
    '- 比较两种解法时给出实际变形或复杂度差异。某种选元更繁琐不代表原函数不存在；声称没有初等原函数须有依据，也不要把推荐顺序写成唯一可行的做法。',
    '- API 输入包含本次可用资料，直接输出文本。资料不足时说明需要核对的具体题面。',
    '',
    '【本次具体优化指令】',
    instruction,
  ].join('\n');
}

/** 生成 · last step (Codex): chapter-level capstone that mixes methods across sections. */
export function buildCapstonePrompt({ unit, courseRoot, outline = '', sectionDigests = [] }) {
  const digests = sectionDigests
    .map((d) => `### ${d.title}\n${(d.digest || '').slice(0, 1500)}`)
    .join('\n\n');
  return [
    '你现在担任双引擎学习工作台中的【Codex 本章综合总控与命题引擎】。',
    `课程：${COURSE_GOAL}。`,
    `当前任务：为「${unit.title}」做本章综合（收官）。`,
    '本章常规教学范围如下；从旧导读与各节摘要中只选本范围内的知识点。',
    sectionListText(unit),
    '',
    textbookSourceRules(courseRoot, unit, null, 'capstone'),
    outline.trim() ? `\n【本章整章备课分配】\n${outline.trim().slice(0, 5000)}` : '',
    digests ? `\n【本章各小节骨架摘要】\n${digests}` : '',
    '',
    '【输出要求（先总结特征与答题技巧，再配 6～8 题防剧透综合检测）】',
    '1. 前半部分：不要重讲零碎基础定义，高密度梳理本章的「① 题眼特征与一眼分流优先级（看到什么结构 3 秒定方向）② 跨节方法串联与提速技巧 ③ 期末选填高频概念/反例陷阱 ④ 公式分层（硬背 vs 现场推）」；',
    '2. 结尾附带一个 ```workbench-blueprint ... ``` 合法 JSON（LaTeX 反斜杠双写转义）：',
    '   - graph 构建整章的全局决策图谱（3 层：题眼特征 → 核心方法分流 → 跨法串联/收尾）；',
    '   - problems 精选 **6～8 道** 打乱方法、绝不标解法标签的综合检测题（`tier` 统一填 `"exam_hold"`，包含 2 道选填概念/反例辨析 + 4～6 道综合计算，取材于教材总习题同型题；keySteps 必须自己演算核对）；',
    '   - pitfalls 提炼本章最致命的 3～5 条考场高频坑位。',
    VISUAL_SCHEMA_GUIDE,
  ]
    .filter((line) => line !== '')
    .join('\n');
}

/** 校验 (Codex): independent check of lecture + problem list, with machine-applicable fixes. */
export function buildVerifyPrompt({ unit, chapter, courseRoot }) {
  const problems = (chapter.visual?.problems || []).map((p) => ({
    id: p.id,
    tier: p.tier,
    label: p.label,
    source: p.source,
    statement: p.statement,
    hint: p.hint,
    keySteps: p.keySteps,
  }));
  return [
    '你现在担任双引擎学习工作台中的【Codex 独立校验引擎】。讲义由另一个引擎写成，你的任务是独立、严格地挑错并给出可直接套用的修正。',
    `课程：${COURSE_GOAL}。`,
    `所属章：${unit?.title || '（未归章）'}`,
    `当前小节：${chapter.title}`,
    '',
    textbookSourceRules(courseRoot, unit, chapter, 'verify'),
    '',
    '【待校验的讲义正文】',
    chapter.polished || '（暂无讲义）',
    '',
    '【待校验的练习题（JSON）】',
    JSON.stringify(problems, null, 2),
    '',
    '【逐项核查】',
    '1. 数学正确性：每个公式、等式变形、定理条件、示范例题的计算过程与结果；每道练习题是否可解、keySteps 的答案是否正确（请亲自演算）。对“只能这样做”“求不出原函数”“没有初等原函数”等断言检查依据，并区分计算较繁与数学上不可行。',
    `2. 教材一致性：定义/定理的表述与条件是否与${TEXTBOOK_NAME}一致；本节教材的核心定义、定理、重要例题题型有没有漏讲。`,
    '3. 教材坐标：逐条将讲义和题单声称的教材例题号、习题号、页码、题干与本节课本转写原文核对，列出核对过的坐标、有错的对应关系和未能核对的项。题干有改动就标明改编，证据不足则报告待核。其他来源也按对应原稿核对。',
    '4. 题单：题面是否剧透解法、难度分层（warmup/challenge）是否合理。',
    '',
    '【输出格式】',
    '## 校验结论',
    '一句话结论 + 发现的问题数（按 高/中/低 统计）。',
    '## 问题清单',
    '逐条编号：严重度（高/中/低）｜位置（讲义哪一节 / 第几题）｜问题｜修正。没有问题就写「未发现问题」。',
    '',
    '最后必须附带一个 ```workbench-fixes ... ``` 代码块，内容为合法 JSON（LaTeX 反斜杠双写转义）：',
    '{',
    '  "lectureFixes": [ { "find": "讲义原文中逐字出现、只出现一次的一段（20～300 字，含原样的 LaTeX）", "replace": "修正后的同一段" } ],',
    '  "problemFixes": [ { "id": "题目 id", "source": "（可选）经原文核实的题源", "statement": "（可选）修正后的题面", "hint": "（可选）", "keySteps": "（可选）修正后的步骤与答案" } ]',
    '}',
    '只修正确实错误或缺失的地方，不要为了改写风格而改；没有可修的就输出空数组。',
  ].join('\n');
}

function extractFencedBlock(text, lang) {
  if (typeof text !== 'string') return null;
  const re = new RegExp('(```|~~~)\\s*' + lang + '\\s*\\n([\\s\\S]*?)\\n\\s*\\1', 'i');
  const m = text.match(re);
  return m ? m[2] : null;
}

export function stripFencedBlock(text, lang) {
  if (typeof text !== 'string') return '';
  const re = new RegExp('(```|~~~)\\s*' + lang + '\\s*\\n[\\s\\S]*?\\n\\s*\\1', 'gi');
  return text.replace(re, '').trim();
}

/** Parse the workbench-fixes block; tolerant of trailing commas. Returns null when absent/invalid. */
export function parseVerifyFixes(text) {
  const raw = extractFencedBlock(text, 'workbench-fixes');
  if (!raw) return null;
  const attempts = [raw, raw.replace(/,\s*([}\]])/g, '$1')];
  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate);
      return {
        lectureFixes: Array.isArray(parsed?.lectureFixes) ? parsed.lectureFixes : [],
        problemFixes: Array.isArray(parsed?.problemFixes) ? parsed.problemFixes : [],
      };
    } catch {
      // try next
    }
  }
  return null;
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count += 1;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

/**
 * Apply lecture text fixes only when the `find` text occurs exactly once (so nothing is changed by guesswork).
 * Returns { text, applied, skipped }.
 */
export function applyLectureFixes(polished, fixes = []) {
  let text = String(polished || '');
  let applied = 0;
  let skipped = 0;
  for (const fix of fixes) {
    const find = typeof fix?.find === 'string' ? fix.find : '';
    const replace = typeof fix?.replace === 'string' ? fix.replace : null;
    if (!find.trim() || replace === null || find === replace) {
      skipped += 1;
      continue;
    }
    if (countOccurrences(text, find) !== 1) {
      skipped += 1;
      continue;
    }
    text = text.replace(find, () => replace);
    applied += 1;
  }
  return { text, applied, skipped };
}

/** Apply problem field fixes by id. Returns { problems, applied }. */
export function applyProblemFixes(problems = [], fixes = []) {
  let applied = 0;
  const byId = new Map();
  for (const fix of fixes) {
    if (fix && typeof fix.id === 'string') byId.set(fix.id, fix);
  }
  const next = problems.map((p) => {
    const fix = byId.get(p.id);
    if (!fix) return p;
    const patched = { ...p };
    let touched = false;
    for (const key of ['source', 'statement', 'hint', 'keySteps']) {
      if (typeof fix[key] === 'string' && fix[key].trim() && fix[key] !== p[key]) {
        patched[key] = fix[key];
        touched = true;
      }
    }
    if (touched) applied += 1;
    return patched;
  });
  return { problems: next, applied };
}

/** Count each listed issue once, independently of the summary or the machine-readable fixes. */
export function summarizeVerifyReport(report) {
  const lines = stripFencedBlock(report, 'workbench-fixes').split('\n').map(line => line.trim());
  const firstLine = lines.find(line => line && !line.startsWith('#')) || '';
  const listHeading = lines.findIndex(line => /^#{1,6}\s+.*问题清单/.test(line));
  const headingLevel = listHeading < 0 ? 0 : lines[listHeading].match(/^#+/)[0].length;
  const counts = { high: 0, mid: 0, low: 0 };
  const severity = { '高': 'high', h: 'high', high: 'high', '中': 'mid', m: 'mid', mid: 'mid', medium: 'mid', '低': 'low', l: 'low', low: 'low' };
  for (const raw of lines.slice(listHeading + 1)) {
    const heading = raw.match(/^(#+)\s/);
    if (heading && heading[1].length <= headingLevel) break;
    const line = raw.replace(/\*\*|__|`/g, '').replace(/^(?:\d+\s*[.、)）]|[-+*])\s*/, '');
    const columns = line.split(/[|｜]/).map(cell => cell.trim()).filter(Boolean);
    const fields = line.startsWith('|') || line.startsWith('｜') ? columns : columns.slice(0, 1);
    for (const field of fields) {
      const match = field.match(/^(?:(?:严重度|严重性|severity)\s*[:：]?\s*)?[[【(（]?\s*(高|中|低|high|medium|mid|low|[hml])\s*[\]】)）]?(?:$|\s+(?!\d)|[:：])/i);
      if (match) {
        counts[severity[match[1].toLowerCase()]]++;
        break;
      }
    }
  }
  const { high, mid, low } = counts;
  return { summary: firstLine.slice(0, 160), high, mid, low, issues: high + mid + low };
}
