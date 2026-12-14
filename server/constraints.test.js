// Project rules that used to be repeated in every prompt. `npm test` now enforces them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['src', 'server'];
const SCAN_FILES = ['index.html', 'workbench.config.example.json', 'README.md'];
const EXT = new Set(['.ts', '.tsx', '.js', '.css', '.html', '.json', '.md']);

function collect() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (EXT.has(path.extname(entry.name)) && !entry.name.endsWith('.test.js')) files.push(full);
    }
  };
  for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir));
  for (const file of SCAN_FILES) if (fs.existsSync(path.join(ROOT, file))) files.push(path.join(ROOT, file));
  return files.map((file) => ({ rel: path.relative(ROOT, file).replaceAll('\\', '/'), text: fs.readFileSync(file, 'utf8') }));
}

const files = collect();

function hexToHsl(hex) {
  const h = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return rgbToHsl(r, g, b);
}

function rgbToHsl(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

// Mint / green / teal / jade: hue 100–190° with real saturation. Near-greys are fine.
const isMint = ({ h, s, l }) => h >= 100 && h <= 190 && s >= 0.22 && l >= 0.15 && l <= 0.97;

test('no mint green / teal colours in styles or components', () => {
  const offenders = [];
  for (const { rel, text } of files) {
    if (!/\.(css|tsx|ts|html)$/.test(rel)) continue;
    text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
        if (isMint(hexToHsl(m[1]))) offenders.push(`${rel}:${i + 1} ${m[0]}`);
      }
      for (const m of line.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/gi)) {
        if (isMint(rgbToHsl(m[1] / 255, m[2] / 255, m[3] / 255))) offenders.push(`${rel}:${i + 1} ${m[0]}`);
      }
    });
  }
  assert.deepEqual(offenders, [], '发现薄荷绿/青绿色值：\n' + offenders.join('\n'));
});

test('retired model gemini-3.8 is not referenced anywhere', () => {
  const offenders = files.filter(({ text }) => /gemini-3\.8/i.test(text)).map(({ rel }) => rel);
  assert.deepEqual(offenders, [], '仍在引用 gemini-3.8：' + offenders.join(', '));
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'workbench.config.example.json'), 'utf8'));
  for (const key of ['agyModel', 'agyTutorModel']) {
    assert.ok(!/^gemini-3\./i.test(config[key] || ''), `workbench.config.example.json 的 ${key} 仍是 gemini-3.x`);
  }
});

test('the companion is always written as "Atri", never a Chinese transliteration', () => {
  // Allowed: the persona file's real filename, and the rule that rewrites the transliteration.
  const allowed = (line) => /亚托莉的说话习惯\.md/.test(line) || /\.replace\(\/亚托莉\/g/.test(line);
  const offenders = [];
  for (const { rel, text } of files) {
    text.split('\n').forEach((line, i) => {
      if (/[亚亞阿艾]托莉|亚特莉/.test(line) && !allowed(line)) offenders.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], '请统一写 Atri：\n' + offenders.join('\n'));
});
