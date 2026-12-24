// Run: npm test (from frontend/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEraser, eraserHits, withCompanions } from '../src/canvas/eraser.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function drawing(r, n = 1500) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = r() * 1200 - 100;
    const y = r() * 3000 - 100;
    const kind = i % 40 === 0 ? 'rectangle' : i % 41 === 0 ? 'text' : i % 97 === 0 ? 'line' : 'freedraw';
    const big = kind === 'line' || i % 301 === 0; // a few strokes the size of a page
    const points = [];
    let px = 0;
    let py = 0;
    for (let k = 0; k < 12; k++) {
      points.push([px, py]);
      px += r() * (big ? 120 : 6);
      py += (r() - 0.5) * (big ? 80 : 5);
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    out.push({
      id: `e${i}`,
      type: kind,
      x,
      y,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      angle: i % 53 === 0 ? 1.1 : 0,
      strokeWidth: 0.4 + r() * 2,
      points,
      pressures: points.map(() => 0.5),
      isDeleted: i % 61 === 0,
      locked: i % 67 === 0,
      groupIds: [],
    });
  }
  return out;
}

test('the grid finds exactly what testing every element would', () => {
  const r = rng(3);
  const elements = drawing(r);
  const eraser = createEraser(elements);
  let found = 0;
  for (let i = 0; i < 600; i++) {
    // half the probes right on an element, half anywhere
    const near = elements[Math.floor(r() * elements.length)];
    const p = i % 2 ? { x: near.x + r() * 8, y: near.y + r() * 8 } : { x: r() * 1300 - 150, y: r() * 3100 - 150 };
    const radius = 3 + r() * 20;
    const hits = new Map();
    eraser.touch(p, radius, hits);
    const expected = elements.filter((el) => eraserHits(el, p, radius)).map((el) => el.id);
    assert.deepEqual([...hits.keys()].sort(), expected.sort(), `probe ${i}`);
    found += expected.length;
  }
  assert.ok(found > 200, `the probes actually hit things (${found})`);
});

test('a stroke already found is not reported again, deleted and locked ones never', () => {
  const el = (id, extra = {}) => ({ id, type: 'freedraw', x: 0, y: 0, width: 10, height: 0, strokeWidth: 1, points: [[0, 0], [10, 0]], groupIds: [], ...extra });
  const eraser = createEraser([el('a'), el('gone', { isDeleted: true }), el('kept', { locked: true })]);
  const found = new Map();
  assert.deepEqual(eraser.touch({ x: 5, y: 0 }, 5, found).map((e) => e.id), ['a']);
  assert.deepEqual(eraser.touch({ x: 5, y: 0 }, 5, found), []);
  assert.deepEqual([...found.keys()], ['a']);
});

test('the toolbar eraser takes the whole group and text bound to a shape', () => {
  const elements = [
    { id: 'a', groupIds: ['inner', 'outer'] },
    { id: 'b', groupIds: ['outer'] },
    { id: 'c', groupIds: ['inner'] },
    { id: 'box', groupIds: [] },
    { id: 'label', groupIds: [], containerId: 'box' },
    { id: 'other', groupIds: [] },
    { id: 'lockedMate', groupIds: ['outer'], locked: true },
  ];
  assert.deepEqual([...withCompanions(elements, new Set(['a', 'box']))].sort(), ['a', 'b', 'box', 'label']);
  assert.deepEqual([...withCompanions(elements, new Set(['other']))], ['other']);
});
