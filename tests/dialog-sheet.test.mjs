import test from 'node:test';
import assert from 'node:assert/strict';
import { DIALOG_DONE_TEXT, DIALOG_PAUSED_TEXT, dialogView } from '../static/js/dialog.js';

const base = { index: 1, total: 5, lineText: 'Segunda línea.', hasAudio: true, guideName: 'Misa' };

test('dialogView hides the sheet before the dialog starts', () => {
  assert.equal(dialogView({ ...base, state: 'idle', index: -1 }), null);
  assert.equal(dialogView({ ...base, state: undefined }), null);
  assert.equal(dialogView(), null);
});

test('dialogView: playing shows the line, the counter and Omitir / Siguiente', () => {
  const v = dialogView({ ...base, state: 'playing' });
  assert.equal(v.state, 'playing');
  assert.equal(v.text, 'Segunda línea.');
  assert.equal(v.note, false);
  assert.equal(v.status, 'Reproduciendo audio');
  assert.equal(v.statusIcon, 'bars');
  assert.equal(v.counter, '2 / 5');
  assert.equal(v.guide, 'Misa');
  assert.equal(v.guideActive, true);
  assert.deepEqual(v.buttons, { skip: true, next: true, replay: false });
});

test('dialogView: a line without audio says "Solo subtítulos" and has no bars', () => {
  const v = dialogView({ ...base, state: 'playing', hasAudio: false });
  assert.equal(v.status, 'Solo subtítulos');
  assert.equal(v.statusIcon, null);
  // Only an explicit false means no clip (main.py sets it); a missing flag keeps the audio label.
  assert.equal(dialogView({ ...base, state: 'playing', hasAudio: undefined }).status, 'Reproduciendo audio');
});

test('dialogView: paused asks to point back at the poster, keeps the counter, no buttons', () => {
  const v = dialogView({ ...base, state: 'paused', index: 1 });
  assert.equal(v.state, 'paused');
  assert.equal(v.text, DIALOG_PAUSED_TEXT);
  assert.equal(v.note, true);
  assert.equal(v.status, 'En pausa');
  assert.equal(v.statusIcon, null);
  assert.equal(v.counter, '2 / 5');
  assert.equal(v.guideActive, false);
  assert.deepEqual(v.buttons, { skip: false, next: false, replay: false });
});

test('dialogView: done and skipped both end with Escuchar otra vez', () => {
  for (const state of ['done', 'stopped']) {
    const v = dialogView({ ...base, state, index: 4 });
    assert.equal(v.state, 'done', state);
    assert.equal(v.text, DIALOG_DONE_TEXT);
    assert.equal(v.note, true);
    assert.equal(v.status, 'Fin de la conversación');
    assert.equal(v.statusIcon, 'check');
    assert.equal(v.counter, null);
    assert.equal(v.guideActive, true);
    assert.deepEqual(v.buttons, { skip: false, next: false, replay: true });
  }
});

test('dialogView: the chip needs a non-empty guideName', () => {
  assert.equal(dialogView({ ...base, state: 'playing', guideName: undefined }).guide, null);
  assert.equal(dialogView({ ...base, state: 'playing', guideName: '  ' }).guide, null);
  assert.equal(dialogView({ ...base, state: 'playing', guideName: 42 }).guide, null);
  assert.equal(dialogView({ ...base, state: 'playing', guideName: ' Makima ' }).guide, 'Makima');
});

test('dialogView: the counter stays within 1..total', () => {
  assert.equal(dialogView({ ...base, state: 'playing', index: 0 }).counter, '1 / 5');
  assert.equal(dialogView({ ...base, state: 'playing', index: -1 }).counter, '1 / 5');
  assert.equal(dialogView({ ...base, state: 'playing', index: 9 }).counter, '5 / 5');
  assert.equal(dialogView({ ...base, state: 'playing', total: 0 }).counter, null);
});

test('muted: the line still plays (subtitles advance) but the sheet says so', () => {
  const v = dialogView({ state: 'playing', index: 0, total: 3, lineText: 'Hola', muted: true });
  assert.equal(v.status, 'Silenciado');
  assert.equal(v.statusIcon, null);
  assert.equal(v.text, 'Hola');
  const subtitlesOnly = dialogView({ state: 'playing', index: 0, total: 3, lineText: 'Hola', hasAudio: false, muted: true });
  assert.equal(subtitlesOnly.status, 'Solo subtítulos');
});
