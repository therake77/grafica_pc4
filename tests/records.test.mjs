import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecords, formatRecord } from '../static/js/records.js';

const fakeStorage = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('keeps the 3 best: higher score first, then faster', () => {
  const r = createRecords(fakeStorage());
  r.add('geft', 2, 20000);
  r.add('geft', 6, 15000);
  r.add('geft', 6, 9000);
  r.add('geft', 4, 20000);
  assert.deepEqual(r.top('geft'), [{ score: 6, ms: 9000 }, { score: 6, ms: 15000 }, { score: 4, ms: 20000 }]);
});

test('each stop has its own records, saved between visits', () => {
  const storage = fakeStorage();
  createRecords(storage).add('acecom', 3, 20000);
  const again = createRecords(storage);
  assert.equal(again.top('acecom').length, 1);
  assert.deepEqual(again.top('greic'), []);
});

test('ignores empty games and broken storage', () => {
  const r = createRecords({ getItem: () => '{oops', setItem: () => { throw new Error('full'); } });
  r.add('geft', 0, 20000);
  assert.deepEqual(r.top('geft'), []);
  r.add('geft', 1, 20000);
  assert.equal(r.top('geft').length, 1);
});

test('formats a record', () => {
  assert.equal(formatRecord({ score: 5, ms: 12340 }, 6), '5/6 en 12,3 s');
});
