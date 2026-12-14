import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readUnits } from './units.js';
import katex from 'katex';
import {
  getChapter, listChapters, ensureWorkbenchInitialized, updateChapter, deleteChapter,
} from './storage.js';
import { isBlueprintVisual } from '../src/utils/blueprintDocument.ts';
import { DEFAULT_CONFIG } from './config.js';

function sandbox(t, seed) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'calculus-sample-'));
  const before = process.env.WORKBENCH_SEED;
  if (seed === undefined) delete process.env.WORKBENCH_SEED;
  else process.env.WORKBENCH_SEED = seed;
  t.after(() => {
    if (before === undefined) delete process.env.WORKBENCH_SEED;
    else process.env.WORKBENCH_SEED = before;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

test('custom course folders start empty and the example config has no secrets', t => {
  const root = sandbox(t);
  assert.deepEqual(listChapters(root), []);
  const example = JSON.parse(fs.readFileSync(new URL('../workbench.config.example.json', import.meta.url), 'utf8'));
  for (const settings of [DEFAULT_CONFIG, example]) {
    for (const key of ['codexApiKey', 'agyApiKey', 'sessionSecret', 'sitePasscodeHash', 'adminPasscodeHash', 'atriUserAddress']) {
      assert.equal(settings[key] || '', '', key);
    }
  }
});

test('the demo is copied once and never overwrites edits or restores a deleted lesson', t => {
  const root = sandbox(t, '1');
  ensureWorkbenchInitialized(root);
  const initial = listChapters(root);
  assert.equal(initial.length, 5);
  assert.equal(initial[0].sectionKey, '4.1');
  const id = initial[0].id;
  updateChapter(root, id, { polished: 'learner changes' });
  ensureWorkbenchInitialized(root);
  assert.equal(getChapter(root, id).polished, 'learner changes');
  for (const item of initial) deleteChapter(root, item.id);
  assert.deepEqual(listChapters(root), []);
});

test('all five bundled lessons open with fresh state, usable graphs and valid math', t => {
  const root = sandbox(t, '1');
  const unit = readUnits(root).find(u => u.id === 'unit_4');
  assert.ok(unit.overviewNote.includes('本章导读'));
  const counts = { '4.1': 7, '4.2': 12, '4.3': 8, '4.4': 8, '4.99': 8 };
  const render = (tex, displayMode = false) => katex.renderToString(tex, { displayMode, throwOnError: true, strict: 'error', trust: false });
  const texts = [unit.overviewNote];
  const chapters = listChapters(root);
  assert.deepEqual(chapters.map(c => c.sectionKey).sort(), Object.keys(counts));
  let figures = 0;
  for (const summary of chapters) {
    const chapter = getChapter(root, summary.id);
    if (chapter.sectionKey === '4.99') assert.equal(unit.capstoneChapterId, chapter.id);
    const visual = chapter.visual;
    assert.ok(isBlueprintVisual(visual), chapter.sectionKey);
    assert.equal(visual.problems.length, counts[chapter.sectionKey]);
    assert.ok(visual.graph.layers.length >= 3);
    const nodes = visual.graph.layers.flatMap(layer => layer.nodes);
    const ids = new Set(nodes.map(n => n.id));
    assert.equal(ids.size, nodes.length);
    for (const node of nodes) {
      assert.equal(node.mastery, 'new');
      if (node.formula) render(node.formula);
      texts.push(node.cue);
    }
    for (const { from, to } of visual.graph.edges) assert.ok(ids.has(from) && ids.has(to));
    for (const item of visual.pitfalls) {
      assert.equal(item.checked, false);
      texts.push(item.symptom, item.checkAction);
    }
    for (const problem of visual.problems) {
      assert.ok(chapter.blueprint.includes(problem.statement), problem.id);
      assert.ok(problem.hint && problem.keySteps);
      assert.equal(problem.status, 'todo');
      texts.push(problem.statement, problem.hint, problem.keySteps);
    }
    texts.push(chapter.blueprint, chapter.polished.replace(/\x60{3}math-plot\s*([\s\S]*?)\x60{3}/g, (_, json) => {
      JSON.parse(json);
      figures++;
      return '';
    }));
  }
  assert.equal(figures, 7);
  for (const text of texts) {
    for (const match of text.matchAll(/\$\$([\s\S]*?)\$\$|\$([^$\n]+)\$/g)) {
      render((match[1] || match[2]).trim(), match[1] !== undefined);
    }
  }
});

test('the reading edition links every illustrated lesson to its local images and plot data', () => {
  let pairs = 0;
  for (const name of ['4.1', '4.2', '4.3', '4.4', 'review']) {
    const folder = new URL('../examples/chapter-04/' + name + '/', import.meta.url);
    const lesson = fs.readFileSync(new URL('lesson.md', folder), 'utf8');
    const figures = [...lesson.matchAll(/^!\[[^\]\n]*\]\((figures\/plot-\d+)\.png\)$/gm)];
    assert.ok(figures.length > 0);
    for (const [, image] of figures) {
      const png = fs.readFileSync(new URL(image + '.png', folder));
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      const spec = JSON.parse(fs.readFileSync(new URL(image + '.json', folder), 'utf8'));
      assert.ok(spec.title && spec.caption);
      assert.ok(lesson.includes('![' + spec.title + '](' + image + '.png)'));
      pairs++;
    }
  }
  assert.equal(pairs, 7);
});
