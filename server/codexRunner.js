import { runCodexTask } from './engines.js';
import { textbookSourceRules } from './textbook.js';
import {
  extractBlueprintVisualBlock,
  getChapter,
  stripBlueprintVisualBlock,
  updateChapter,
} from './storage.js';

export const VISUAL_SCHEMA_GUIDE = `{
  "sectionTitle": "章节简短标题",
  "goalTag": "如：高等数学（上）· 知识与方法",
  "figureCaption": "Fig. 1: 一句话概括本节知识结构与解题路径",
  "sources": [
    { "category": "课本|课件|作业|期末真题|讲义资料", "ref": "精确页码/例题号/学年题号", "note": "简短说明" }
  ],
  "graph": {
    "layers": [
      {
        "id": "layer_1",
        "label": "STAGE I · 概念根基",
        "tone": "slate|teal|ochre|plum",
        "nodes": [
          { "id": "n1", "title": "节点名", "formula": "核心 LaTeX 公式（不要带$$）", "cue": "触发特征或必守条件", "mastery": "solid|watch|new" }
        ]
      }
    ],
    "edges": [
      { "from": "n1", "to": "n2", "label": "简短转化/判定条件", "style": "solid|dashed" }
    ]
  },
  "problems": [
    {
      "id": "p1",
      "label": "短标题（如 上手 #1 / 进阶 #1 / 综合 #1，严禁剧透方法标签）",
      "tier": "warmup|challenge|exam_hold|extra",
      "sectionHint": "对应的核心分点关键词（方便一键回看知识点）",
      "source": "题源坐标",
      "statement": "完整题面（Markdown + LaTeX，绝不剧透方法；选填辨析题也可直接写题面与选项）",
      "hint": "最小 1 步落笔提示（前端默认折叠防剧透）",
      "keySteps": "关键变形骨架与答案（前端默认折叠）",
      "status": "todo|stuck|mastered|skipped"
    }
  ],
  "pitfalls": [
    { "id": "pit1", "title": "易错点标题", "symptom": "为什么会错", "checkAction": "当场自查动作", "checked": false }
  ]
}`;

export function buildCodexPrompt({ chapter, instruction, courseRoot, taskType = 'blueprint' }) {
  const attachList =
    chapter.attachments?.length > 0
      ? chapter.attachments.map((p) => `- ${p}`).join('\n')
      : '（无额外指定附件）';
  const references = textbookSourceRules(courseRoot, null, chapter, taskType === 'block' ? 'capstone' : 'section');

  const existingBp = chapter.blueprint?.trim()
    ? `\n\n【当前已有的教研对账表或骨架（请在此基础上核销、增补与完善）】\n${stripBlueprintVisualBlock(chapter.blueprint).slice(0, 12000)}`
    : '';

  if (taskType === 'scan') {
    return [
      '你现在担任双引擎学习工作台中的【Codex 严谨备料与五源对账引擎】。',

      `当前学习章节：${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
      '',
      '【本次参考资料】',
      references,
      attachList,
      existingBp,
      '',
      '【本轮任务定位（只做五源覆盖对账，暂不写长篇讲义，也不需要输出 JSON 代码块）】',
      '1. 依据本轮已附的五类资料摘录（课本、课件、配套练习、参考试题、练习集或补充讲义），输出结构清晰、高信息密度的《资料覆盖对账矩阵》；',
      '2. 必须列出配套练习对应的每一道题号、参考试题涉及本节的选择/填空/计算/证明题号，以及选填概念陷阱与边界符号红线；',
      '3. 末尾必须单列【审阅回执】：诚实汇报本轮实际提供并核对了哪些资料、页码，缺少原题全文时标待核；',
      '4. 本轮通过 API 提供资料。文件路径仅用于来源定位；无法直接读取文件。缺少的题面或条件标待核。直接输出 Markdown 对账表即可。',
      '',
      '【本次具体指令】',
      instruction,
    ].join('\n');
  }

  if (taskType === 'block') {
    return [
      '你现在担任双引擎学习工作台中的【Codex 板块收官总控与综合命题引擎】。',

      `当前板块收官主题：${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
      '',
      '【本次参考资料】',
      references,
      attachList,
      existingBp,
      '',
      '【板块收官输出要求（先总结特征与答题技巧，再配 6～8 题防剧透综合检测）】',
      '1. 前半部分：不要重讲零碎课本基础定义，而是高密度梳理本大板块的「① 全局特征与一眼分流优先级（看到什么结构 3 秒定方向）② 高频答题与提速技巧（跨方法串联、速算捷径）③ 期末选填高频概念/反例陷阱 ④ 公式分层（硬背 vs 现场推）」；',
      '2. 结尾处：附带一个 ```workbench-blueprint ... ``` 合法 JSON（LaTeX 反斜杠双写转义）：',
      '   - graph 构建整个板块的全局决策图谱（3 层：题眼特征 → 核心方法分流 → 跨法串联/收尾）；',
      '   - problems 精选 **6～8 道** 彻底打乱方法、绝不标解法标签的综合检测题（`tier` 统一填 `"exam_hold"`，固定包含 **2 道选填概念/反例辨析 + 4～6 道综合计算/参考试题考法变式**，不要塞入示范例题）；',
      '   - pitfalls 提炼本板块最致命的 3～5 条考场高频坑位。',
      VISUAL_SCHEMA_GUIDE,
      '3. 严禁修改工作区任何文件，直接输出最终回复。',
      '',
      '【本次用户指令】',
      instruction,
    ].join('\n');
  }

  return [
    '你现在担任双引擎学习工作台中的【Codex 教研与选题引擎】。',

    `当前学习小节：${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
    '',
    '【本次参考资料】',
    references,
    attachList,
    existingBp,
    '',
    '【输出格式要求（按“一个小节 · 总—分—总（3～5 个核心分点）+ 少而精 5～7 题”组织）】',
    '1. 前半部分：用高信息密度 Markdown + LaTeX 按「本小节全貌与资料坐标 → 3～5 个核心知识点分点（示范例题直接配在对应分点内，不单独拆“示范例题精讲”大节）→ 横向识别总对比与公式分层 → 少而精 5～7 题防剧透题单」输出；',
    '2. 结尾处：务必附带一个 ```workbench-blueprint ... ``` 代码块，严格输出合法 JSON（LaTeX 反斜杠双写转义如 \\\\int），题单严格遵守少而精原则（**总计 5～7 题，严禁堆题，示范例题留在讲义正文不要写进 JSON problems**）：',
    '   - `tier: "warmup"`（**上手试手 2～3 题**）：每核心分点最多 1 道最干净的基础题，用来刚学完试一下怎么用；',
    '   - `tier: "challenge"`（**进阶拔高 3～4 题**）：稍难或带坑的精选母题，固定包含 **1 道选填概念/反例辨析 + 1 道防惯性诱饵题 + 1～2 道作业难题或参考试题考法变式**；',
    '   - 不需要预填 `spaced` 或 `exam_hold`（错题复盘由学生做题标卡壳自动收集，综合大练留在板块收官做）；每题填好 `sectionHint` 对应所属分点关键词，题面与标题绝不剧透解法标签；',
    VISUAL_SCHEMA_GUIDE,
    '3. 不要修改工作区里的任何文件，直接把结果作为最终回复输出。',
    '',
    '【本次用户指令】',
    instruction,
  ].join('\n');
}

export async function executeCodexRun({
  courseRoot,
  chapterId,
  instruction,
  taskType = 'blueprint',
  model,
  effort,
  onEvent = () => {},
  onStarted = () => {},
  runner = runCodexTask,
}) {
  const chapter = getChapter(courseRoot, chapterId);
  if (!chapter) {
    throw Object.assign(new Error('chapter not found'), { status: 404 });
  }
  const prompt = buildCodexPrompt({
    chapter,
    instruction: String(instruction || '').trim(),
    courseRoot,
    taskType,
  });
  const started = runner({
    cwd: courseRoot,
    prompt,
    model,
    effort,
    onEvent,
  });
  if (started?.runId) {
    onStarted(started.runId);
  }
  const result = await started.promise;
  if (!result.cancelled && result.text) {
    const extractedVisual = taskType === 'scan' ? null : extractBlueprintVisualBlock(result.text);
    const patch = {
      blueprint: result.text,
      snapshot: true,
    };
    if (extractedVisual) patch.visual = extractedVisual;
    const updated = updateChapter(courseRoot, chapterId, patch);
    return {
      cancelled: false,
      text: result.text,
      threadId: null,
      chapter: updated,
    };
  }
  return {
    cancelled: true,
    text: result.text || '',
    threadId: null,
    chapter: getChapter(courseRoot, chapterId),
  };
}
