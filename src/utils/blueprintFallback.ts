import { readBlueprintDocument } from './blueprintDocument.ts';
import type { BlueprintVisual, VisualEdge, VisualLayer, VisualNode, VisualPitfall, VisualProblem, VisualSource } from '../types';

function parseMarkdownTable(sectionText: string): string[][] {
  const rows: string[][] = [];
  const lines = sectionText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    if (cells.length >= 2 && !cells.every((cell) => /^:?-{2,}:?$/.test(cell))) rows.push(cells);
  }
  return rows;
}

function stripMdLinks(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(<[^>]+>\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*/g, '')
    .trim();
}

/**
 * Smart parser that handles BOTH Codex's exact 5-block format (`## 1.` .. `## 5.`)
 * and arbitrary free-form Codex Markdown, turning them directly into a CCF-A visual model.
 */
export function buildFallbackVisual(markdown: string, chapterTitle: string): BlueprintVisual | null {
  const clean = (markdown || '')
    .replace(/```(?:workbench-blueprint|blueprint-json)\s*\r?\n[\s\S]*?```/gi, '')
    .trim();
  if (!clean) return null;
  if (/^## .*资料坐标/m.test(clean)) {
    try { return readBlueprintDocument(markdown, chapterTitle).visual; } catch { /* Legacy or partially edited draft. */ }
  }

  const h1Match = clean.match(/^#\s+([^\n]+)/m);
  const sectionTitle = h1Match ? h1Match[1].trim() : chapterTitle || '教研框架与选题';

  // Split top-level `## ` sections
  const secMatches = [...clean.matchAll(/^##\s+([^\n]+)$/gm)];
  const sections: Array<{ title: string; body: string }> = [];
  for (let i = 0; i < secMatches.length; i++) {
    const start = (secMatches[i].index || 0) + secMatches[i][0].length;
    const end = i + 1 < secMatches.length ? secMatches[i + 1].index || clean.length : clean.length;
    sections.push({
      title: secMatches[i][1].trim(),
      body: clean.slice(start, end).trim(),
    });
  }

  // 1. Sources (Section 1 table or inline matches)
  const sources: VisualSource[] = [];
  const sec1 = sections.find((s) => /资料坐标|定位|资料/.test(s.title));
  if (sec1) {
    const rows = parseMarkdownTable(sec1.body);
    for (let i = 1; i < rows.length; i++) {
      const catRaw = stripMdLinks(rows[i][0]);
      const refRaw = stripMdLinks(rows[i][1]);
      const cat = /课本|同济|教材/.test(catRaw)
        ? '课本'
        : /课件/.test(catRaw)
        ? '课件'
        : /作业/.test(catRaw)
        ? '作业'
        : /A\s*卷|真题|期末/.test(catRaw)
        ? '期末真题'
        : '讲义资料';
      sources.push({ category: cat, ref: refRaw.slice(0, 140) });
    }
  }

  // 2. Knowledge Graph (Section 2 `###` subsections)
  const sec2 = sections.find((s) => /知识骨架|核心知识|严格条件/.test(s.title));
  const layers: VisualLayer[] = [];
  const edges: VisualEdge[] = [];
  if (sec2) {
    const subMatches = [...sec2.body.matchAll(/^###\s+([^\n]+)$/gm)];
    const subNodes: VisualNode[] = [];
    for (let i = 0; i < subMatches.length; i++) {
      const title = subMatches[i][1].trim();
      const start = (subMatches[i].index || 0) + subMatches[i][0].length;
      const end = i + 1 < subMatches.length ? subMatches[i + 1].index || sec2.body.length : sec2.body.length;
      const body = sec2.body.slice(start, end).trim();
      const mathMatch = body.match(/\$\$([\s\S]*?)\$\$/) || body.match(/\$([^$\n]{3,65})\$/);
      const cueLine = body
        .split(/\r?\n/)
        .map((l) => l.replace(/^[-*>\d.\s]+/, '').replace(/\*\*/g, '').trim())
        .find((l) => l.length > 8 && !l.startsWith('$$') && !l.startsWith('|'));
      subNodes.push({
        id: `n_sub_${i}`,
        title: title.slice(0, 26),
        formula: mathMatch ? mathMatch[1].replace(/\n/g, ' ').trim().slice(0, 72) : undefined,
        cue: cueLine ? cueLine.slice(0, 68) : undefined,
        mastery: i === 0 ? 'new' : 'watch',
      });
    }

    if (subNodes.length > 0) {
      layers.push({
        id: 'l_core',
        label: 'STAGE I · 核心换元与方法模块',
        tone: 'slate',
        nodes: subNodes.slice(0, 2),
      });
      if (subNodes.length > 2) {
        layers.push({
          id: 'l_ext',
          label: 'STAGE II · 延伸技巧与恒等变形',
          tone: 'teal',
          nodes: subNodes.slice(2, 4),
        });
        edges.push({
          from: subNodes[0].id,
          to: subNodes[2].id,
          label: '三角化简衔接',
          style: 'dashed',
        });
      }
    }
  }

  // Fallback nodes if no Section 2
  if (layers.length === 0) {
    const headings = [...clean.matchAll(/^#{2,4}\s+([^\n]+)$/gm)].slice(0, 4);
    if (headings.length > 0) {
      layers.push({
        id: 'l_auto',
        label: 'STAGE I · 核心知识节点（自动抽取）',
        tone: 'slate',
        nodes: headings.map((h, i) => ({
          id: `auto_${i}`,
          title: h[1].replace(/\*\*/g, '').trim().slice(0, 26),
          mastery: 'new' as const,
        })),
      });
    }
  }

  // 3. Demo Problems (Section 3 `### 例 ...`)
  const problems: VisualProblem[] = [];
  const sec3 = sections.find((s) => /示范例题|例题骨架/.test(s.title));
  if (sec3) {
    const exMatches = [...sec3.body.matchAll(/^###\s+([^\n]+)$/gm)];
    for (let i = 0; i < exMatches.length; i++) {
      const label = exMatches[i][1].trim();
      const start = (exMatches[i].index || 0) + exMatches[i][0].length;
      const end = i + 1 < exMatches.length ? exMatches[i + 1].index || sec3.body.length : sec3.body.length;
      const body = sec3.body.slice(start, end).trim();
      const srcMatch = body.match(/\*\*题源\*\*\s*([^\n]+)/);
      const triggerMatch = body.match(/\*\*触发特征\*\*\s*([^\n]+)/);
      const firstMath = body.match(/\$\$[\s\S]*?\$\$/);
      const source = srcMatch ? srcMatch[1].trim() : '示范例题';
      const triggerIdx = body.indexOf('**触发特征**');
      const statement =
        triggerIdx > 0
          ? body.slice(0, triggerIdx).replace(/\*\*题源\*\*[^\n]*\n?/, '').trim()
          : firstMath
          ? firstMath[0]
          : body.slice(0, 220);
      const keySteps = triggerIdx >= 0 ? body.slice(triggerIdx).trim() : body;
      problems.push({
        id: `demo_${i}`,
        label,
        tier: 'demo',
        source,
        statement,
        hint: triggerMatch ? triggerMatch[1].trim() : undefined,
        keySteps,
        status: 'todo',
      });
    }
  }

  // 4. Independent & Spaced Problems (Section 4 `### 当堂独立` / `### 隔天混练`)
  const sec4 = sections.find((s) => /独立练习|混练|题单/.test(s.title));
  if (sec4) {
    const groupMatches = [...sec4.body.matchAll(/^###\s+([^\n]+)$/gm)];
    const groups =
      groupMatches.length > 0
        ? groupMatches.map((m, i) => ({
            name: m[1].trim(),
            body: sec4.body
              .slice(
                (m.index || 0) + m[0].length,
                i + 1 < groupMatches.length ? groupMatches[i + 1].index : sec4.body.length
              )
              .trim(),
          }))
        : [{ name: '当堂独立', body: sec4.body }];

    for (const grp of groups) {
      const tier = /隔天|混练/.test(grp.name)
        ? 'spaced'
        : /估分|保留/.test(grp.name)
        ? 'exam_hold'
        : 'independent';
      const itemMatches = [...grp.body.matchAll(/^\d+\.\s+/gm)];
      for (let i = 0; i < itemMatches.length; i++) {
        const start = (itemMatches[i].index || 0) + itemMatches[i][0].length;
        const end =
          i + 1 < itemMatches.length ? itemMatches[i + 1].index || grp.body.length : grp.body.length;
        const itemText = grp.body
          .slice(start, end)
          .replace(/^[ \t]{3}/gm, '')
          .trim();
        const srcLine = itemText.match(/题源[为是：:]\s*([^。\n]+)/);
        problems.push({
          id: `${tier}_${i}`,
          label: `${grp.name} #${i + 1}`,
          tier,
          source: srcLine ? srcLine[1].trim() : grp.name,
          statement: itemText,
          status: 'todo',
        });
      }
    }
  }

  // 5. Pitfalls (Section 5 table)
  const pitfalls: VisualPitfall[] = [];
  const sec5 = sections.find((s) => /易错|自查/.test(s.title));
  if (sec5) {
    const rows = parseMarkdownTable(sec5.body);
    for (let i = 1; i < rows.length; i++) {
      pitfalls.push({
        id: `pit_${i}`,
        title: stripMdLinks(rows[i][0]),
        checkAction: rows[i][1] || '',
        symptom: rows[i][2] ? `作答记录：${rows[i][2]}` : '',
        checked: false,
      });
    }
  }

  return {
    sectionTitle,
    goalTag: '高等数学（上）· 知识与方法',
    figureCaption: `Fig. 1: ${sectionTitle} — 知识结构、选题梯度与自查路径图`,
    sources,
    graph: { layers, edges },
    problems,
    pitfalls,
  };
}
