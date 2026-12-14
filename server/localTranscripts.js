import fs from 'node:fs';
import path from 'node:path';

export function listLocalTranscriptFiles(courseRoot) {
  const dirs = [
    { dir: path.join(courseRoot, 'output', '教研骨架'), prefix: 'output/教研骨架', tag: '教研骨架' },
    { dir: path.join(courseRoot, 'output', '对话记录'), prefix: 'output/对话记录', tag: '对话记录' },
  ];
  const out = [];
  for (const { dir, prefix, tag } of dirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        out.push({
          name,
          relPath: `${prefix}/${name}`,
          tag,
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });
      }
    } catch {
      // ignore
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function parseLocalTranscriptMarkdown(absPath) {
  if (!fs.existsSync(absPath)) return null;
  const raw = fs.readFileSync(absPath, 'utf8');
  const sections = [];
  // Split by `### HH:MM:SS · Role` headings (matches exported Markdown conversation headings)
  const regex = /^### +((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d[ \t]+·[ \t]+[^\r\n]+)$/gm;
  const matches = [...raw.matchAll(regex)];
  if (matches.length === 0) {
    return {
      title: path.basename(absPath, '.md'),
      turns: [{ index: 0, role: 'assistant', phase: '', timestamp: '', text: raw.trim() }],
    };
  }
  for (let i = 0; i < matches.length; i++) {
    const heading = matches[i][1].trim();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : raw.length;
    const body = raw.slice(start, end).trim();
    if (!body) continue;
    const isProgress = heading.includes('（进度）') || heading.includes('(进度)');
    const isUser = heading.includes('用户');
    if (isProgress) continue;
    sections.push({
      index: sections.length,
      role: isUser ? 'user' : 'assistant',
      phase: '',
      timestamp: heading,
      text: body,
    });
  }
  return {
    title: path.basename(absPath, '.md'),
    turns: sections,
  };
}
