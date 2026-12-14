import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { BlueprintVisual, VisualPitfall, VisualProblem } from '../types.ts';

const parser = unified().use(remarkParse).use(remarkGfm);
type Block = ReturnType<typeof parser.parse>['children'][number];

const headings = [
  /资料坐标|五类资料/,
  /核心知识骨架|知识骨架.*条件/,
  /示范例题|例题骨架/,
  /独立练习|隔天混练.*题单/,
  /易错清单|易错.*自查/,
];
const sourceKinds = ['课本', '课件', '作业', '期末真题', '讲义资料'];
const visualLanguage = /^(?:workbench-blueprint|blueprint-json)$/i;

export interface BlueprintPreview {
  title: string;
  visual: BlueprintVisual;
  warnings: string[];
}

export function contentKey(value: string): string {
  // Keep formula characters and punctuation in the identity, ignoring layout whitespace.
  let hash = 0xcbf29ce484222325n;
  for (const ch of value.normalize('NFC').replace(/\s+/gu, ' ').trim()) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(ch.codePointAt(0)!)) * 0x100000001b3n);
  }
  return hash.toString(36);
}

function rawText(markdown: string, node: { position?: { start: { offset?: number }; end: { offset?: number } } }): string {
  return markdown.slice(node.position?.start.offset, node.position?.end.offset).trim();
}

function plainText(markdown: string): string {
  return markdown
    .replace(/\[([^\]]+)\]\((?:<[^>]+>|[^)]+)\)/g, '$1')
    .replace(/\\\|/g, '|')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .trim();
}

function rows(markdown: string, blocks: Block[]): string[][] {
  return blocks.flatMap((node) => node.type === 'table'
    ? node.children.slice(1).map((row) => row.children.map((cell) =>
        rawText(markdown, cell).replace(/^\|/, '').replace(/(?<!\\)\|$/, '').trim()))
    : []);
}

function subdivide(markdown: string, blocks: Block[]) {
  const sections: Array<{ label: string; blocks: Block[] }> = [{ label: '', blocks: [] }];
  for (const block of blocks) {
    if (block.type === 'heading' && block.depth === 3) {
      const label = plainText(rawText(markdown, block).replace(/^###\s+/, ''));
      sections.push({ label, blocks: [] });
    } else {
      sections.at(-1)!.blocks.push(block);
    }
  }
  return sections;
}

function sourceCategory(label: string): string {
  if (/课本|教材|同济/.test(label)) return '课本';
  if (/课件|PPT/i.test(label)) return '课件';
  if (/作业/.test(label)) return '作业';
  if (/真题|期末|A\s*卷/.test(label)) return '期末真题';
  return '讲义资料';
}

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value);
const validText = (value: unknown): value is string =>
  typeof value === 'string' && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value);
const required = (value: unknown): value is string => validText(value) && !!value.trim();
const optional = (value: unknown) => value === undefined || validText(value);
const oneOf = (value: unknown, options: string[]) => value === undefined || (typeof value === 'string' && options.includes(value));

function validIds(items: unknown[], check: (item: RecordValue) => boolean): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (!record(item) || !required(item.id) || seen.has(item.id) || !check(item)) return false;
    seen.add(item.id);
  }
  return true;
}

export function isBlueprintVisual(value: unknown): value is BlueprintVisual {
  if (!record(value) || !required(value.sectionTitle) || !optional(value.goalTag) || !optional(value.figureCaption)) return false;
  if (!Array.isArray(value.sources) || !value.sources.every((row) =>
    record(row) && required(row.category) && required(row.ref) && optional(row.note))) return false;
  if (!Array.isArray(value.problems) || !validIds(value.problems, (p) =>
    required(p.label) && required(p.statement) && required(p.source) && required(p.tier) &&
    oneOf(p.tier, ['demo', 'warmup', 'independent', 'challenge', 'spaced', 'exam_hold', 'extra']) &&
    oneOf(p.status, ['todo', 'stuck', 'mastered', 'skipped']) &&
    optional(p.sectionHint) && optional(p.hint) && optional(p.keySteps) && optional(p.checkAction))) return false;
  if (!Array.isArray(value.pitfalls) || !validIds(value.pitfalls, (p) =>
    required(p.title) && validText(p.checkAction) && optional(p.symptom) &&
    (p.checked === undefined || typeof p.checked === 'boolean') &&
    oneOf(p.category, ['mistake', 'memorize', 'derived']))) return false;
  const graph = value.graph;
  if (!record(graph) || !Array.isArray(graph.layers) || !Array.isArray(graph.edges)) return false;
  const nodeIds = new Set<string>();
  if (!validIds(graph.layers, (layer) => required(layer.label) &&
    oneOf(layer.tone, ['slate', 'teal', 'ochre', 'plum']) &&
    Array.isArray(layer.nodes) && validIds(layer.nodes, (node) => {
      if (typeof node.id !== 'string' || nodeIds.has(node.id) || !required(node.title) ||
        !optional(node.formula) || !optional(node.cue) || !oneOf(node.mastery, ['solid', 'watch', 'new'])) return false;
      nodeIds.add(node.id);
      return true;
    }))) return false;
  return graph.edges.every((edge) => record(edge) && typeof edge.from === 'string' &&
    typeof edge.to === 'string' && nodeIds.has(edge.from) && nodeIds.has(edge.to) &&
    optional(edge.label) && oneOf(edge.style, ['solid', 'dashed']));
}

export function parseEmbeddedVisual(markdown: string): BlueprintVisual | null {
  const clean = markdown.replace(/^\uFEFF/, '');
  if (!/(?:workbench-blueprint|blueprint-json)/i.test(clean)) return null;
  const blocks = parser.parse(clean).children;
  const embedded = blocks.filter((block) => block.type === 'code' && visualLanguage.test(block.lang || ''));
  if (embedded.length !== 1 || embedded[0].type !== 'code') return null;
  try {
    const value: unknown = JSON.parse(embedded[0].value);
    return isBlueprintVisual(value) ? value : null;
  } catch {
    return null;
  }
}

function extractNodeCue(markdown: string, blocks: Block[]): string | undefined {
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const text = rawText(markdown, block).trim();
      if (!text || text.startsWith('$$')) continue;
      return plainText(text.split(/(?<=。)/, 1)[0]);
    }
    if (block.type === 'list') {
      for (const item of block.children) {
        const text = rawText(markdown, item)
          .replace(/^(?:\d+[.)]|[-+*])\s+/, '')
          .split(/\r?\n/)
          .find((line) => line.trim() && !line.trim().startsWith('$$'));
        if (text) return plainText(text.split(/(?<=。)/, 1)[0]);
      }
    }
  }
  return undefined;
}

function getProblems(markdown: string, examples: Block[], exercises: Block[]): VisualProblem[] {
  const problems: VisualProblem[] = [];
  for (const { label, blocks } of subdivide(markdown, examples)) {
    if (!label || !blocks.length) continue;
    const text = blocks.map((block) => rawText(markdown, block)).join('\n\n');
    const [question, steps] = text.split(/^\*\*触发特征\*\*\s*[:：]?\s*/m, 2);
    const explicitSource = question.match(/^\*\*题源\*\*\s*[:：]?\s*([^\n]+)/m);
    const questionStart = explicitSource?.[1].search(/(?<=[。；])\s*(?:求|计算|设|已知|在|证明|验证|讨论|判别)/) ?? -1;
    const source = explicitSource
      ? explicitSource[1].slice(0, questionStart >= 0 ? questionStart : undefined).trim()
      : '示范例题';
    const statement = question.replace(/^\*\*题源\*\*[^\n]*/m,
      explicitSource && questionStart >= 0 ? explicitSource[1].slice(questionStart).trim() : '').trim();
    if (statement) problems.push({
      id: 'demo_' + contentKey(statement), tier: 'demo', label, source, statement,
      keySteps: steps?.trim(), status: 'todo',
    });
  }

  for (const { label, blocks } of subdivide(markdown, exercises)) {
    const tier = /估分|保留|预留|自测/.test(label) ? 'exam_hold' : /隔天|混练/.test(label) ? 'spaced' : 'independent';
    const group = tier === 'exam_hold' ? '预留自测' : tier === 'spaced' ? '隔天混练' : '当堂独立';
    for (const block of blocks) {
      if (block.type !== 'list') continue;
      for (const item of block.children) {
        const text = rawText(markdown, item).replace(/^(?:\d+[.)]|[-+*])\s+/, '').replace(/^ {2,4}/gm, '');
        const sourceLine = /(?:\*\*题源\*\*\s*[:：]?|题源[为是：:])\s*([^\r\n。]+)。(?!\*)/;
        const source = text.match(sourceLine) || text.match(/(?:\*\*题源\*\*\s*[:：]?|题源[为是：:])\s*([^\r\n]+)/);
        const statement = (source ? text.replace(source[0], '') : text).trim();
        if (!statement) continue;
        const id = tier + '_' + contentKey(statement);
        if (problems.some((p) => p.id === id)) continue;
        problems.push({
          id, tier, label: group + ' #' + (problems.filter((p) => p.tier === tier).length + 1),
          source: source?.[1].trim() || '原文未标题源', statement, status: 'todo',
        });
      }
    }
  }
  return problems.filter((problem, i) => problems.findIndex((other) => other.id === problem.id) === i);
}

export function readBlueprintDocument(input: string, fallbackTitle = ''): BlueprintPreview {
  const markdown = input.replace(/^\uFEFF/, '');
  const blocks = parser.parse(markdown).children;
  const rootTitle = blocks.find((block) => block.type === 'heading' && block.depth === 1);
  const title = rootTitle ? plainText(rawText(markdown, rootTitle).replace(/^#\s+/, '')) : fallbackTitle.trim() || '本节教研骨架';
  const sections: Block[][] = [];
  let current = -1;
  for (const block of blocks) {
    if (block.type === 'heading' && block.depth === 2) {
      const label = plainText(rawText(markdown, block).replace(/^##\s+/, ''));
      current = headings.findIndex((heading) => heading.test(label));
      if (current >= 0) {
        if (sections[current]) throw new Error('教研骨架含有重复分块，请一次导入一个小节。');
        sections[current] = [];
      }
    } else if (current >= 0) {
      sections[current].push(block);
    }
  }
  if (headings.some((_, index) => !sections[index])) {
    throw new Error('请使用包含资料坐标、核心知识、示范例题、独立题单和易错自查的五块教研骨架。');
  }
  const warnings: string[] = [];
  const hasEmbedded = blocks.some((node) => node.type === 'code' && visualLanguage.test(node.lang || ''));
  const embedded = hasEmbedded ? parseEmbeddedVisual(markdown) : null;
  if (hasEmbedded && !embedded) throw new Error('workbench-blueprint 的 JSON、字段类型或图谱引用无效，请修正后再导入。');

  const sources = rows(markdown, sections[0]).flatMap(([label, ref, note]) =>
    label && ref ? [{ category: sourceCategory(plainText(label)), ref: plainText(ref), note: note ? plainText(note) : undefined }] : []);
  const missing = sourceKinds.filter((kind) => !sources.some((source) => source.category === kind));
  if (missing.length) warnings.push('原文资料表待补：' + missing.join('、'));
  const nodes = subdivide(markdown, sections[1]).filter(({ label }) => label).map(({ label, blocks }) => {
    const body = blocks.map((block) => rawText(markdown, block)).join('\n');
    const formula = body.match(/\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/);
    return {
      id: 'node_' + contentKey(label), title: label,
      formula: (formula?.[1] || formula?.[2])?.trim(),
      cue: extractNodeCue(markdown, blocks),
      mastery: 'new' as const,
    };
  }).filter((node, i, all) => all.findIndex((entry) => entry.id === node.id) === i);
  const embeddedByStatement = new Map(
    (embedded?.problems || []).map((item) => [contentKey(item.statement), item])
  );
  const parsedProblems = getProblems(markdown, sections[2], sections[3]).map((problem) => {
    const match = embeddedByStatement.get(contentKey(problem.statement));
    if (!match) return problem;
    return {
      ...problem,
      sectionHint: problem.sectionHint ?? match.sectionHint,
      hint: problem.hint ?? match.hint,
      keySteps: problem.keySteps ?? match.keySteps,
      checkAction: problem.checkAction ?? match.checkAction,
    };
  });
  const pitfalls = rows(markdown, sections[4]).flatMap(([title, action, symptom]): VisualPitfall[] =>
    title && action ? [{
      id: 'pit_' + contentKey(title + '\n' + action), title: plainText(title), checkAction: action,
      symptom: symptom || '', checked: false,
    }] : []);
  const visual: BlueprintVisual = {
    sectionTitle: title,
    goalTag: embedded?.goalTag || '高等数学（上）· 知识与方法',
    figureCaption: embedded?.figureCaption,
    sources: sources.length ? sources : embedded?.sources || [],
    graph: embedded?.graph || { layers: nodes.length ? [{ id: 'core', label: '核心知识点', nodes }] : [], edges: [] },
    problems: parsedProblems.length ? parsedProblems : embedded?.problems || [],
    pitfalls: pitfalls.length ? pitfalls : embedded?.pitfalls || [],
  };
  if (!isBlueprintVisual(visual)) throw new Error('骨架中有重复的自查条目或结构错误，请核对原文。');
  return { title, visual, warnings };
}
