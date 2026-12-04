import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCAN_TEXT,
  createScanSheet,
  loadingHint,
  scanHintDue,
  scanHintKind,
  scanHintText,
} from '../static/js/scan-sheet.js';

const stats = (overrides = {}) => ({ mean: 0.4, gain: 1, clipped: 0, ...overrides });

test('without stats (mock camera) the hint is always framing', () => {
  assert.equal(scanHintKind(null), 'framing');
});

test('a dark frame or a high auto-gain means low light', () => {
  assert.equal(scanHintKind(stats({ mean: 0.149 })), 'lowlight');
  assert.equal(scanHintKind(stats({ gain: 2.51 })), 'lowlight');
});

test('the low-light thresholds are strict', () => {
  assert.equal(scanHintKind(stats({ mean: 0.15 })), 'framing');
  assert.equal(scanHintKind(stats({ gain: 2.5 })), 'framing');
});

test('clipped highlights mean glare', () => {
  assert.equal(scanHintKind(stats({ clipped: 0.21 })), 'glare');
  assert.equal(scanHintKind(stats({ clipped: 0.2 })), 'framing');
});

test('low light wins over glare', () => {
  assert.equal(scanHintKind(stats({ mean: 0.1, clipped: 0.5 })), 'lowlight');
});

test('framing uses the distance text, the others their fixed text', () => {
  const framing = 'Párate a unos 2,3 m del póster y apúntalo con el teléfono vertical.';
  assert.equal(scanHintText('framing', framing), framing);
  assert.equal(scanHintText('lowlight', framing), SCAN_TEXT.lowlight);
  assert.equal(scanHintText('glare', framing), 'Hay reflejos: inclina el teléfono.');
});

test('loading and failed guide hints', () => {
  assert.deepEqual(loadingHint('Astronomía', false), { kind: 'loading', text: 'Cargando guía de Astronomía…' });
  assert.deepEqual(loadingHint('Astronomía', true), {
    kind: 'failed',
    text: 'No se pudo cargar el guía de esta parada.',
  });
});

test('the hint is due after 3 s of searching, every 500 ms', () => {
  assert.equal(scanHintDue(10_000, null, 0), false); // a poster is in view
  assert.equal(scanHintDue(12_999, 10_000, 0), false);
  assert.equal(scanHintDue(13_001, 10_000, 0), true);
  assert.equal(scanHintDue(13_400, 10_000, 13_001), false);
  assert.equal(scanHintDue(13_502, 10_000, 13_001), true);
});

test('the DOM wrapper only writes what changed', () => {
  const writes = [];
  const track = (target, name) =>
    new Proxy(target, {
      set(obj, key, value) {
        writes.push(`${name}.${String(key)}`);
        obj[key] = value;
        return true;
      },
    });
  const sheet = track({ hidden: true, dataset: track({}, 'dataset') }, 'sheet');
  const text = track({ textContent: '' }, 'text');
  const ui = createScanSheet({ sheet, text });

  ui.show('framing', 'a');
  assert.deepEqual(writes, ['dataset.kind', 'text.textContent', 'sheet.hidden']);
  assert.equal(sheet.hidden, false);

  writes.length = 0;
  ui.show('framing', 'a');
  assert.deepEqual(writes, []);

  ui.show('lowlight', 'b');
  assert.deepEqual(writes, ['dataset.kind', 'text.textContent']);

  writes.length = 0;
  ui.hide();
  ui.hide();
  assert.deepEqual(writes, ['sheet.hidden']);
  assert.equal(sheet.hidden, true);
});
