import fs from 'node:fs';
import path from 'node:path';
import { coursePlanSections } from './courseScope.js';
import { parseSectionKey } from './units.js';
import { assertInsideRoot, getWorkbenchDir } from './workbenchPaths.js';

const chapters = ['','一','二','三','四','五','六','七','八','九','十','十一','十二'];
const indexPath = 'references/题目索引.md';

// Numeric ranges occur in video directory names, and individual subquestions can span sections.
function sectionNumbers(text) {
  const result = new Set();
  const pattern = /(?:§\s*)?(\d{1,2})\.(\d{1,2})(?:\s*[–—~-]\s*§?\s*(\d{1,2})\.(\d{1,2}))?/g;
  for (const [, major, minor, endMajor, endMinor] of String(text || '').matchAll(pattern)) {
    result.add(`${+major}.${+minor}`);
    if (major === endMajor) {
      for (let i = +minor + 1; i <= +endMinor; i++) result.add(`${+major}.${i}`);
    }
  }
  return [...result];
}

function sourceFiles(root) {
  const cache = new Map();
  function entries(directory, directories = false) {
    const actual = assertInsideRoot(root, directory);
    if (!fs.existsSync(actual)) return [];
    return fs.readdirSync(actual, { withFileTypes: true })
      .filter(entry => directories ? entry.isDirectory() : entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => entry.name).sort();
  }
  function read(relative) {
    if (!cache.has(relative)) {
      const file = assertInsideRoot(root, relative);
      cache.set(relative, fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : []);
    }
    return cache.get(relative);
  }
  return { entries, read };
}

function rowsForSections(lines, keys) {
  const result = [];
  for (const [i, line] of lines.entries()) {
    if (/^## 拓展备查/.test(line)) break;
    const m = line.match(/^\| (期末卷|练习集|KIRA (?:基础篇|强化篇)例题) \| ([^|]+?) \| ([^|]+?) \| ([^|]+?) \| ([^|]+?) \| (.+) \|$/);
    if (!m) continue;
    const tags = sectionNumbers(m[5]);
    if (tags.some(key => keys.includes(key))) {
      result.push({ source: m[1], id: m[2], type: m[3], tags: m[5], summary: m[6], line: i + 1,
        primary: keys.includes(tags[0]) });
    }
  }
  return result.sort((a, b) => Number(b.primary) - Number(a.primary));
}

function sample(lines, start, maxChars, stopAt) {
  const output = [];
  let length = 0;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i].trim();
    if (i > start && stopAt?.test(line)) break;
    if (!line) continue;
    if (length + line.length > maxChars) break;
    output.push(line);
    length += line.length + 1;
  }
  return output.join('\n');
}

function textbookSource(files, file, key, verify) {
  const lines = files.read(file);
  const items = [file, ...lines.slice(0, 4).filter(line => line.startsWith('>'))];
  const limit = verify ? 16000 : 7000;
  const questionHeading = /^###\s+(?:例\s*)?\d+\s*[｜|]/;
  const labels = [];
  let size = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.startsWith('### ') && !/^本节无(?:例题|习题)/.test(line)) continue;
    const title = line.replace(/^### /, '');
    labels.push(`L${i + 1} ${title}`);
    let body = '';
    if (questionHeading.test(line)) {
      body = sample(lines, i + 1, verify ? 1100 : 280, /^(?:#|\*\*(?:解|答案|提示))/);
    } else if (i < 160 && size < 3000) {
      body = sample(lines, i + 1, 360, /^#/);
    }
    if (body && size + body.length + title.length < limit) {
      items.push(`L${i + 1} ${title}\n${body}`);
      size += body.length + title.length + 15;
    }
  }
  items.splice(2, 0, `§${key} 原稿标题及定位：${labels.join('；')}`);
  return items.join('\n');
}

// Resolve a printed locator to the actual document, respecting repeated numbers in different parts.
function indexedSource(files, row) {
  let file, index = -1;
  if (row.source.startsWith('KIRA')) {
    const m = row.id.match(/^(第[一二三四五六七八九十]+章).*?(【例[\d.]+】).*?PDF\s*(\d+)/);
    if (!m) return '';
    const directory = `references/kira/${row.source.includes('基础篇') ? '基础篇' : '强化篇'}`;
    const name = files.entries(directory).find(n => n.startsWith(m[1] + '_'));
    if (!name) return '';
    file = `${directory}/${name}`;
    let currentPage = '';
    index = files.read(file).findIndex(line => {
      const heading = line.match(/^## PDF\s+(\d+)/);
      if (heading) currentPage = heading[1];
      return currentPage === m[3] && line.replace(/^[*#\s-]+/, '').startsWith(m[2]);
    });
  } else {
    const exam = row.source === '期末卷';
    const year = row.id.match(/^(\d{4}-\d{4}) A卷/);
    if (exam && !year) return '';
    file = exam ? `references/exams/${year[1]}_期末A卷.md` : 'references/practice/练习集.md';
    const part = row.id.match(/([一二三四五六七八九十]+)、/);
    const number = exam ? row.id.match(/第\s*(\d+)\s*题/) : row.id.match(/题\s*(\d+)/);
    if (!number) return '';
    let currentPart = '';
    const indices = [];
    for (const [i, line] of files.read(file).entries()) {
      const m = line.match(/^##\s+([一二三四五六七八九十]+)、/);
      if (m) currentPart = m[1];
      const q = line.match(/^###\s+(?:第\s*)?(\d+)(?:\s*题)?\s*[｜|]/);
      if (q?.[1] === number[1] && (!part || part[1] === currentPart)) indices.push(i);
    }
    index = row.id.includes('后题') ? indices.at(-1) : indices[0];
  }
  if (index == null || index < 0) return '';
  const lines = files.read(file);
  const first = row.source.startsWith('KIRA') ? index : index + 1;
  const statement = sample(lines, first, 460, /^(?:#|\*\*(?:解答|答案|解析)|\*\*【例)/);
  return `${file}:L${index + 1}\n${statement}`;
}

function schoolFile(files, segment, key) {
  const [major, minor] = key.split('.');
  const directory = `${segment}/第${chapters[+major]}章`;
  const name = files.entries(directory).find(item => segment === 'courseware'
    ? new RegExp(`^D${major}_${minor}(?!\\d)`).test(item) : item.startsWith(key + '_'));
  return name ? `${directory}/${name}` : '';
}

function videoSources(files, keys, compact) {
  const found = [];
  for (const name of files.entries('references/videos', true)) {
    if (!name.startsWith('§') || !sectionNumbers(name.split(/\s+/)[0]).some(key => keys.includes(key))) continue;
    const file = `references/videos/${name}/学习笔记.md`;
    const lines = files.read(file);
    if (!lines.length) continue;
    const hits = [];
    let sectionMatches = false;
    for (const [i, line] of lines.entries()) {
      if (!/^#{2,5}\s/.test(line)) continue;
      const tagged = [...line.matchAll(/§\s*(\d+\.\d+(?:\s*[–—-]\s*§?\d+\.\d+)?)/g)]
        .flatMap(m => sectionNumbers(m[1]));
      if (/^##\s/.test(line)) sectionMatches = tagged.some(key => keys.includes(key));
      const match = tagged.length ? tagged.some(key => keys.includes(key))
        : sectionMatches || sectionNumbers(name.split(/\s+/)[0]).length === 1;
      if (match && /\?t=\d+/.test(line)) {
        const body = !compact && hits.length < 2
          ? sample(lines, i + 1, 350, /^(?:#|!\[)/) : '';
        hits.push([`L${i + 1} ${line.replace(/^#+ /, '')}`, body].filter(Boolean).join('\n'));
      }
      if (hits.length >= (compact ? 1 : 4)) break;
    }
    found.push([file, ...hits].join('\n'));
  }
  return found;
}

export function buildSectionSources({ courseRoot, chapter, unit, mode = 'section' }) {
  const whole = ['overview','capstone'].includes(mode) || chapter?.kind === 'capstone' || /\.99$/.test(chapter?.sectionKey || '');
  const planned = unit?.plan || [];
  const titleRange = chapter?.title?.match(/§\s*\d+\.\d+\s*[–—-]\s*§?\s*\d+\.\d+/)?.[0];
  const key = chapter?.sectionKey || titleRange || parseSectionKey(chapter?.title)
    || planned.find(p => p.title === chapter?.title)?.key;
  const keys = [...new Set((whole ? coursePlanSections(planned).map(p => p.key) : [key]).flatMap(sectionNumbers))];
  const prefix = '【按节核对的本地参考资料】';
  if (!courseRoot || !fs.existsSync(courseRoot) || !keys.length) return `${prefix}\n缺少可核对的课程目录或节号。请标记来源待核。`;
  const root = getWorkbenchDir(courseRoot);
  if (!fs.existsSync(root)) return `${prefix}\n尚无本地转写目录。请标记来源待核。`;
  const files = sourceFiles(root);
  const output = [prefix, `以下路径相对于课程工作台目录，L 表示行号。以下摘录是本次可用的资料正文。文件路径仅用于标注来源，API 模型没有本机文件访问工具。仅有索引而无完整题面的条目不得声称已核对。教材、参考试题、练习集、KIRA、视频分别标注来源；改编或自编题标明身份。跨节题依索引的对应小问选材。`];
  const rows = rowsForSections(files.read(indexPath), keys);
  for (const target of keys) {
    if (!chapters[Number(target.split('.')[0])]) continue;
    const book = schoolFile(files, 'references/textbook', target);
    const slides = schoolFile(files, 'courseware', target);
    const hw = schoolFile(files, 'references/homework', target);
    // For a cross-section or whole-chapter prompt keep every local source reachable.
    output.push(`§${target} 教材${book ? ' ' + (whole || keys.length > 1 ? book : textbookSource(files, book, target, mode === 'verify')) : '转写缺失，具体题号待核'}`);
    if (slides) {
      const lines = files.read(slides);
      output.push(`课堂课件 ${slides}${whole ? '' : '\n' + sample(lines, Math.max(0, lines.findIndex(l => /^## Slide/.test(l))), 720)}`);
    }
    if (hw) {
      const lines = files.read(hw);
      output.push(`平时作业 ${hw}${whole ? '' : '\n' + sample(lines, 0, mode === 'verify' ? 1200 : 720)}`);
    }
  }
  if (whole) {
    for (const major of new Set(keys.map(k => +k.split('.')[0]))) {
      const directory = `references/textbook/第${chapters[major]}章`;
      for (const name of files.entries(directory).filter(n => n.startsWith('总习题'))) output.push(`教材章末原题 ${directory}/${name}`);
      const slidesDir = `courseware/第${chapters[major]}章`;
      const review = new RegExp(`^D${major}_?复习`);
      for (const name of files.entries(slidesDir).filter(n => review.test(n))) {
        const lines = files.read(`${slidesDir}/${name}`);
        const first = Math.max(0, lines.findIndex(l => /^## Slide/.test(l)));
        output.push(`章末复习课件 ${slidesDir}/${name}\n${sample(lines, first, 1800)}`);
      }
    }
  }
  for (const source of ['期末卷','练习集','KIRA 基础篇例题','KIRA 强化篇例题']) {
    const candidates = rows.filter(r => r.source === source);
    if (!candidates.length) { output.push(`${source}：题目索引中无当前范围记录。`); continue; }
    const selected = whole
      ? keys.map(k => candidates.find(r => sectionNumbers(r.tags).includes(k))).filter(Boolean)
      : candidates.slice(0, 7);
    const unique = [...new Set(selected)];
    output.push(`${source}（${indexPath}，命中 ${candidates.length} 条）`);
    for (const [i, r] of unique.entries()) {
      const checkOriginal = whole || i < 3 || r.source === '期末卷';
      const locator = checkOriginal ? indexedSource(files, r) : '';
      output.push(`L${r.line} ${r.id}｜${r.type}｜${r.tags}｜${r.summary}`);
      if (locator) output.push(whole ? locator.split('\n')[0] : locator);
      else if (checkOriginal) output.push('该索引条目尚未匹配到原文题面，引用前须核实。');
    }
  }
  output.push(...videoSources(files, keys, whole));
  const oldNotes = 'references/videos/第四章_一高数视频笔记.md';
  if (keys.some(k => /^4\.[1-4]$/.test(k)) && files.read(oldNotes).length) {
    output.push(`第四章板书时间点旧笔记：${oldNotes}。视频引文优先使用相应节的带字幕学习笔记。`);
  }
  const text = output.join('\n');
  if (text.length <= 26000) return text;
  const lastLine = text.lastIndexOf('\n', 26000);
  return text.slice(0, lastLine) + '\n本次摘录已到长度上限；未包含的正文标为来源待核，避免补写原题号。';
}
