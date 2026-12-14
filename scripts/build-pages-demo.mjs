import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_STYLE_GUIDE } from '../server/storage.js';
import { DEFAULT_UNITS } from '../server/units.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE_DIR = path.join(ROOT, 'examples', 'chapter-04');
const DEMO_OUT = path.join(ROOT, 'public', 'demo');
const FILES_OUT = path.join(DEMO_OUT, 'files');

fs.rmSync(DEMO_OUT, { recursive: true, force: true });
fs.mkdirSync(FILES_OUT, { recursive: true });

const FOLDERS = ['4.1', '4.2', '4.3', '4.4', 'review'];
const nowIso = '2026-12-14T00:00:00.000Z';

const chapters = FOLDERS.map((folder) => {
  const dir = path.join(EXAMPLE_DIR, folder);
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const visual = JSON.parse(read('visual.json'));
  const review = folder === 'review';
  const id = `ch_demo_${folder.replaceAll('.', '_')}`;
  const polished = read('lesson.md').replace(/^!\[[^\]\n]*\]\(figures\/(plot-\d+)\.png\)$/gm, (_, plotId) =>
    ['```math-plot', read(`figures/${plotId}.json`).trim(), '```'].join('\n')
  );
  return {
    id,
    unitId: 'unit_4',
    sectionKey: review ? '4.99' : folder,
    kind: review ? 'capstone' : 'section',
    title: visual.sectionTitle,
    subtitle: '示范课 · ' + visual.goalTag,
    completedAt: null,
    lastOpenedAt: null,
    prefetch: null,
    gen: null,
    verify: null,
    attachments: [],
    resumeNote: '',
    sectionProgress: {},
    createdAt: nowIso,
    updatedAt: nowIso,
    hasBlueprint: true,
    hasPolished: true,
    hasVisual: true,
    blueprint: read('practice.md'),
    polished,
    visual,
    tutorMessages: [],
    history: [],
    verifyReport: '',
  };
});

const overviewNote = fs.readFileSync(path.join(EXAMPLE_DIR, 'overview.md'), 'utf8');
const units = DEFAULT_UNITS.map((unit) => {
  if (unit.id !== 'unit_4') return { ...unit, sections: [], capstone: null };
  return {
    ...unit,
    overviewNote,
    capstoneChapterId: chapters.find((ch) => ch.kind === 'capstone')?.id ?? null,
  };
});

const rawTexts = {};
function buildTree(dir, relPrefix = 'examples/chapter-04') {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const nodes = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = `${relPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      nodes.push({
        name: entry.name,
        path: rel,
        isDir: true,
        children: buildTree(full, rel),
      });
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      const kind =
        ext === '.md' ? 'md' : ext === '.png' || ext === '.jpg' || ext === '.webp' ? 'image' : ext === '.json' ? 'json' : 'other';
      const stat = fs.statSync(full);
      if (kind === 'md' || kind === 'json') {
        rawTexts[rel] = fs.readFileSync(full, 'utf8');
      } else if (kind === 'image') {
        const dest = path.join(FILES_OUT, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(full, dest);
      }
      nodes.push({
        name: entry.name,
        path: rel,
        isDir: false,
        kind,
        size: stat.size,
      });
    }
  }
  return nodes;
}

const tree = [
  {
    name: 'chapter-04',
    path: 'examples/chapter-04',
    isDir: true,
    children: buildTree(EXAMPLE_DIR),
  },
];

const bundle = {
  chapters,
  units,
  styleGuide: DEFAULT_STYLE_GUIDE,
  tree,
  rawTexts,
};

fs.writeFileSync(path.join(DEMO_OUT, 'bundle.json'), JSON.stringify(bundle), 'utf8');
console.log(`Built static demo bundle with ${chapters.length} chapters at public/demo/bundle.json`);
