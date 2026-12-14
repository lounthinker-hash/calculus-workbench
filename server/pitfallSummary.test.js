import assert from 'node:assert/strict';
import test from 'node:test';
import { preparePitfallNote } from '../src/utils/pitfallSummary.ts';

test('saved pitfall retains the complete formula beyond the old 72-character limit', () => {
  const formula = String.raw`先积后求导$\dfrac{\mathrm{d}}{\mathrm{d}x}\left[\displaystyle\int f(x)\,\mathrm{d}x\right] = f(x)$`;
  assert.ok(formula.length > 72);
  assert.deepEqual(preparePitfallNote(formula, '遮住推导回忆一次。'), {
    title: formula,
    checkAction: '遮住推导回忆一次。',
  });
});

test('long mathematical notes move intact into the rendered details', () => {
  const formula = String.raw`$$\int ${'x+'.repeat(110)}1\,\mathrm{d}x$$`;
  const note = preparePitfallNote(formula, '求导验算。');
  assert.equal(note.title, '公式与要点复习');
  assert.equal(note.checkAction, `${formula}\n\n求导验算。`);
  assert.ok(note.title.length <= 200 && note.checkAction.length <= 1500);
});

test('oversized notes fail validation instead of saving a cut-off formula', () => {
  assert.equal(preparePitfallNote(`$${'x+'.repeat(800)}1$`, '验算'), null);
  assert.equal(preparePitfallNote('标题', 'a'.repeat(1501)), null);
  assert.equal(preparePitfallNote('  ', ''), null);
});
