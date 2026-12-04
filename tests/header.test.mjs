import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeader, headerView } from '../static/js/header.js';

const stopName = 'Astronomía';

test('scanning without a paused dialog: tour overline, searching title', () => {
  for (const dialogState of [undefined, 'idle', 'playing', 'stopped', 'done']) {
    assert.deepEqual(headerView({ phase: 'scanning', stopName, dialogState }), {
      overline: 'Recorrido AR',
      title: 'Buscando póster…',
      detected: false,
      searching: true,
    });
  }
});

test('scanning with a paused dialog: paused overline, stop name', () => {
  assert.deepEqual(headerView({ phase: 'scanning', stopName, dialogState: 'paused' }), {
    overline: 'Diálogo en pausa',
    title: stopName,
    detected: false,
    searching: false,
  });
});

test('loading: poster detected with the check, stop name', () => {
  for (const dialogState of [undefined, 'paused', 'done']) {
    assert.deepEqual(headerView({ phase: 'loading', stopName, dialogState }), {
      overline: 'Póster detectado',
      title: stopName,
      detected: true,
      searching: false,
    });
  }
});

test('viewing: "Estás viendo", stop name, whatever the dialog state', () => {
  for (const dialogState of [undefined, 'idle', 'playing', 'paused', 'stopped', 'done']) {
    assert.deepEqual(headerView({ phase: 'viewing', stopName, dialogState }), {
      overline: 'Estás viendo',
      title: stopName,
      detected: false,
      searching: false,
    });
  }
});

test('an unknown phase falls back to scanning', () => {
  assert.equal(headerView({ stopName }).title, 'Buscando póster…');
});

function fakeDom() {
  const writes = [];
  const el = (name, text) => ({
    get textContent() {
      return text;
    },
    set textContent(v) {
      writes.push(name);
      text = v;
    },
  });
  const classes = new Set(['is-searching']);
  const root = {
    classList: {
      contains: (c) => classes.has(c),
      toggle: (c, on) => {
        writes.push('class');
        if (on) classes.add(c);
        else classes.delete(c);
      },
    },
  };
  return { dom: { root, overline: el('overline', 'Recorrido AR'), title: el('title', 'Buscando póster…') }, writes, classes };
}

test('createHeader only touches the DOM when something changes', () => {
  const { dom, writes, classes } = fakeDom();
  const header = createHeader(dom);

  header.update(headerView({ phase: 'scanning', stopName }));
  assert.deepEqual(writes, [], 'server markup already shows the scanning state');

  header.update(headerView({ phase: 'loading', stopName }));
  assert.deepEqual(writes, ['overline', 'title', 'class', 'class']);
  assert.equal(dom.overline.textContent, 'Póster detectado');
  assert.equal(dom.title.textContent, stopName);
  assert.ok(classes.has('is-detected'));
  assert.ok(!classes.has('is-searching'));

  writes.length = 0;
  header.update(headerView({ phase: 'loading', stopName }));
  assert.deepEqual(writes, []);

  header.update(headerView({ phase: 'viewing', stopName }));
  assert.deepEqual(writes, ['overline', 'class']);
  assert.ok(!classes.has('is-detected'));
});
