// Run: npm test (from frontend/)
// The continuous scroll of an EPUB (epubFlow.js): the parts that need no browser — which chapter is next, which one is under a line,
// where a share of the book falls, what the screen covers of a chapter, which chapters are to be loaded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjacentIndex, chapterAtLine, sectionAt, screenShare, nearScreen, neededChapters } from '../src/reader/epubFlowMath.js';

const secs = (...linears) => linears.map((l) => ({ linear: l }));
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test('the next and the previous chapter skip those outside the reading order, and end at the ends of the book', () => {
  const s = secs('yes', 'no', 'no', 'yes', 'yes');
  assert.equal(adjacentIndex(s, 0, 1), 3);
  assert.equal(adjacentIndex(s, 3, -1), 0);
  assert.equal(adjacentIndex(s, 3, 1), 4);
  assert.equal(adjacentIndex(secs('yes', 'yes'), 0, -1), null);
  assert.equal(adjacentIndex(secs('yes', 'yes'), 1, 1), null);
  assert.equal(adjacentIndex(secs('yes', 'no'), 0, 1), null);
});

test('the chapter being read is the last one that starts at or above the line', () => {
  const tops = [{ index: 2, top: 0 }, { index: 3, top: 900 }, { index: 4, top: 2000 }];
  assert.equal(chapterAtLine(tops, 0), 2);
  assert.equal(chapterAtLine(tops, 899), 2);
  assert.equal(chapterAtLine(tops, 900), 3);
  assert.equal(chapterAtLine(tops, 5000), 4);
  assert.equal(chapterAtLine(tops, -50), 2, 'a line above them all is in the first');
  assert.equal(chapterAtLine([], 10), null);
});

test('a share of the whole book is a chapter and a share of it', () => {
  // three chapters: 20 % of the book, none (no text), 80 %
  const fractions = [0, 0.2, 0.2, 1];
  const s = secs('yes', 'yes', 'yes');
  assert.deepEqual(sectionAt(fractions, s, 0.1), [0, 0.5]);
  const [i, share] = sectionAt(fractions, s, 0.6);
  assert.equal(i, 2);
  near(share, 0.5);
  assert.equal(sectionAt(fractions, s, 0.2)[0], 2, 'a chapter that holds no text is skipped');
  assert.deepEqual(sectionAt(fractions, s, 0), [0, 0]);
  assert.deepEqual(sectionAt(fractions, s, -3), [0, 0]);
  assert.deepEqual(sectionAt(fractions, s, 1), [2, 1]);
  assert.deepEqual(sectionAt(fractions, s, 7), [2, 1]);
  const t = secs('no', 'yes', 'yes', 'no');
  assert.equal(sectionAt([0, 0, 0.5, 1, 1], t, 0)[0], 1, 'the start is the first chapter of the reading order');
  assert.equal(sectionAt([0, 0, 0.5, 1, 1], t, 1)[0], 2, 'the end is the last one');
  assert.deepEqual(sectionAt([], s, 0.5), [0, 0], 'no numbers, no failure');
});

test('what foliate is told of the screen: the part of the chapter above it and the part it covers', () => {
  const r = screenShare({ screenTop: 300, screenHeight: 200, chapterTop: 100, chapterHeight: 1000 });
  near(r.fraction, 0.2);
  near(r.size, 0.2);
  assert.equal(screenShare({ screenTop: 0, screenHeight: 200, chapterTop: 100, chapterHeight: 1000 }).fraction, 0, 'above the chapter is its start');
  assert.deepEqual(screenShare({ screenTop: 2000, screenHeight: 200, chapterTop: 100, chapterHeight: 1000 }), { fraction: 1, size: 0 });
  const last = screenShare({ screenTop: 1000, screenHeight: 400, chapterTop: 100, chapterHeight: 1000 });
  near(last.fraction + last.size, 1);
  assert.deepEqual(screenShare({ screenTop: 0, screenHeight: 10, chapterTop: 0, chapterHeight: 0 }), { fraction: 0, size: 0 });
});

test('a chapter is kept while it is on the screen or within reach of it, and let go when it is far', () => {
  const view = { scrollTop: 1000, viewHeight: 800 };
  assert.ok(nearScreen({ top: 900, height: 500 }, view, 0));
  assert.ok(nearScreen({ top: 1900, height: 500 }, view, 200));
  assert.ok(nearScreen({ top: 200, height: 700 }, view, 200));
  assert.ok(!nearScreen({ top: 3000, height: 500 }, view, 200));
  assert.ok(!nearScreen({ top: 0, height: 500 }, view, 200));
});

test('the chapters to load: the neighbours of the one being read, and more while the text does not reach far enough', () => {
  const sections = secs('yes', 'yes', 'yes', 'yes', 'yes');
  const base = { sections, scrollTop: 1500, viewHeight: 800, reach: 1000 };
  assert.deepEqual(neededChapters({ ...base, loaded: [{ index: 2, top: 0, height: 5000 }], ref: 2 }), { next: 3, prev: 1 }, 'the neighbours are there before they are needed');

  const around = [{ index: 1, top: 0, height: 3000 }, { index: 2, top: 3100, height: 5000 }, { index: 3, top: 8200, height: 4000 }];
  assert.deepEqual(neededChapters({ ...base, scrollTop: 4000, loaded: around, ref: 2 }), { next: null, prev: null }, 'nothing more once they are, and the text reaches far enough');

  const short = [{ index: 1, top: 0, height: 300 }, { index: 2, top: 400, height: 300 }, { index: 3, top: 800, height: 300 }];
  const r = neededChapters({ ...base, scrollTop: 400, viewHeight: 700, loaded: short, ref: 2 });
  assert.equal(r.next, 4, 'short chapters: the screen is not covered far enough yet');
  assert.equal(r.prev, 0);

  assert.equal(neededChapters({ ...base, scrollTop: 0, loaded: [{ index: 0, top: 0, height: 300 }], ref: 0 }).prev, null, 'nothing before the first chapter');
  assert.equal(neededChapters({ ...base, sections: secs('yes', 'yes'), scrollTop: 0, loaded: [{ index: 0, top: 0, height: 300 }, { index: 1, top: 400, height: 300 }], ref: 1 }).next, null, 'nothing after the last');
  assert.deepEqual(neededChapters({ ...base, loaded: [], ref: 0 }), { next: null, prev: null });
});
