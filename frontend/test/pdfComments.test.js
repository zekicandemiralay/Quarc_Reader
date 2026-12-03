// Run: npm test (from frontend/)
// The comments already in a PDF: reading them (checked against real pdf.js output), and what is done to them in the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commentsOf, applyActions, visibleComments, withAction, newReply, removedRefs, hitComment, badgeRect, parsePdfDate, isFileRef, CommentIndex } from '../src/reader/pdfComments.js';
import { newSticky, shapeMarks, hitMark, mergeMarks, markChanges, restoreMarks, deleteMark } from '../src/reader/marks.js';
import { commentedPdf, readAnnotations } from './commentedPdf.js';
import { exportAnnotatedPdf } from '../src/reader/exportPdf.js';
import { buildPages } from '../src/reader/geometry.js';

test('PDF dates are read, whatever their time zone', () => {
  assert.equal(parsePdfDate("D:20260105103000+02'00'"), Date.UTC(2026, 0, 5, 8, 30, 0));
  assert.equal(parsePdfDate("D:20260105103000-05'00'"), Date.UTC(2026, 0, 5, 15, 30, 0));
  assert.equal(parsePdfDate('D:20260106090000Z'), Date.UTC(2026, 0, 6, 9, 0, 0));
  assert.equal(parsePdfDate('D:2026'), Date.UTC(2026, 0, 1));
  assert.equal(parsePdfDate(''), null);
  assert.equal(parsePdfDate(null), null);
  assert.equal(parsePdfDate('yesterday'), null);
});

test('a real PDF\'s comments come out as threads: the text, who, when, replies and status', async () => {
  const { bytes, highlightRef, stickyRef } = await commentedPdf();
  const [page] = await readAnnotations(bytes);
  const comments = commentsOf(page.viewport, page.annotations);
  assert.equal(comments.length, 2, JSON.stringify(comments.map((c) => [c.subtype, c.text])));
  const hl = comments.find((c) => c.ref === highlightRef);
  assert.equal(hl.subtype, 'Highlight');
  assert.equal(hl.author, 'Ann');
  assert.equal(hl.text, 'Check this opening — ünlü');
  assert.equal(hl.date, Date.UTC(2026, 0, 5, 8, 30, 0));
  assert.equal(hl.status, 'Completed');
  assert.deepEqual(hl.replies.map((r) => [r.author, r.text]), [['Bob', 'Looks right to me']]);
  assert.equal(hl.refs.length, 3, 'the comment, its reply and its status entry');
  assert.match(hl.color, /^#[0-9a-f]{6}$/);
  // page-local px: the quad's x 72 pt -> 96 px, its top (842 - 713 pt) -> 172 px
  assert.ok(Math.abs(hl.rects[0][0] - 96) < 1 && Math.abs(hl.rects[0][1] - 172) < 1, JSON.stringify(hl.rects));
  const sticky = comments.find((c) => c.ref === stickyRef);
  assert.equal(sticky.subtype, 'Text');
  assert.equal(sticky.author, 'Cem');
  assert.equal(sticky.text, 'A sticky note in the margin');
  assert.equal(sticky.status, null);
});

const viewport = { convertToViewportRectangle: ([x1, y1, x2, y2]) => [x1, 1000 - y1, x2, 1000 - y2] };
const ann = (extra) => ({ id: '1R', subtype: 'Highlight', rect: [10, 900, 110, 920], contentsObj: { str: '' }, titleObj: { str: '' }, ...extra });

test('grouped annotations are one comment, our own export\'s sticky twin is folded in, popups and widgets are not comments', () => {
  const comments = commentsOf(viewport, [
    ann({ id: '1R', subtype: 'StrikeOut', contentsObj: { str: 'replace this' } }),
    ann({ id: '2R', subtype: 'Caret', rect: [112, 900, 118, 920], inReplyTo: '1R', replyType: 'Group' }),
    ann({ id: '3R', rect: [200, 700, 300, 720], contentsObj: { str: 'my note' } }),
    ann({ id: '4R', subtype: 'Text', rect: [302, 704, 318, 720], contentsObj: { str: 'my note' }, titleObj: { str: 'Quarc Reader' } }),
    ann({ id: '5R', subtype: 'Popup', contentsObj: { str: 'x' } }),
    ann({ id: '6R', subtype: 'Widget', contentsObj: { str: 'x' } }),
    ann({ id: '7R', rect: [10, 100, 60, 120] }), // a highlight with nothing to say
  ]);
  assert.deepEqual(comments.map((c) => c.ref), ['1R', '3R']);
  assert.equal(comments[0].rects.length, 2, 'the caret belongs to the strike-through');
  assert.ok(comments[1].refs.includes('4R'), 'the twin goes with it (hidden and removed together)');
  assert.deepEqual(commentsOf(viewport, undefined), []);
});

test('a status or a text written later wins; replies are in order; a reply to a reply stays in the thread', () => {
  const comments = commentsOf(viewport, [
    ann({ id: '1R', contentsObj: { str: 'root' } }),
    ann({ id: '2R', subtype: 'Text', inReplyTo: '1R', replyType: 'R', contentsObj: { str: 'second' }, creationDate: 'D:20260102000000Z' }),
    ann({ id: '3R', subtype: 'Text', inReplyTo: '2R', replyType: 'R', contentsObj: { str: 'third' }, creationDate: 'D:20260103000000Z' }),
    ann({ id: '4R', subtype: 'Text', inReplyTo: '1R', replyType: 'R', contentsObj: { str: 'first' }, creationDate: 'D:20260101000000Z' }),
    ann({ id: '5R', subtype: 'Text', inReplyTo: '1R', state: 'Rejected', stateModel: 'Review', creationDate: 'D:20260105000000Z' }),
    ann({ id: '6R', subtype: 'Text', inReplyTo: '1R', state: 'Accepted', stateModel: 'Review', creationDate: 'D:20260104000000Z' }),
    ann({ id: '7R', subtype: 'Text', inReplyTo: '1R', state: 'Marked', stateModel: 'Marked', contentsObj: { str: 'Marked set by x' } }),
  ]);
  assert.equal(comments.length, 1);
  assert.deepEqual(comments[0].replies.map((r) => r.text), ['first', 'second', 'third']);
  assert.equal(comments[0].status, 'Rejected', 'the newer review state');
});

test('what is done to a comment is kept as marks: status, edited text, replies, removal — all on top of the file\'s', () => {
  const [comment] = commentsOf(viewport, [ann({ id: '9R', contentsObj: { str: 'original' } })]);
  let marks = withAction([], comment, { status: 'Completed' }, 100);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].id, 'pdf:9R');
  assert.deepEqual(marks[0].rects, [], 'older apps draw nothing');
  assert.equal(applyActions(comment, marks).status, 'Completed');
  marks = withAction(marks, comment, { text: 'edited' }, 200);
  const now = applyActions(comment, marks);
  assert.equal(now.text, 'edited');
  assert.equal(now.edited, true);
  assert.equal(now.status, 'Completed', 'the earlier action is kept');
  marks = withAction(marks, comment, { status: 'None' }, 300);
  assert.equal(applyActions(comment, marks).status, null, 'reopened');
  assert.ok(marks[0].u >= 300);

  const reply = newReply(comment, 'I agree', 'zeki');
  marks = [...marks, reply];
  assert.deepEqual(applyActions(comment, marks).replies.map((r) => [r.text, r.own]), [['I agree', true]]);
  assert.equal(applyActions(comment, deleteMark(marks, reply.id)).replies.length, 0);

  marks = withAction(marks, comment, { removed: true }, 400);
  assert.equal(visibleComments([comment], marks).length, 0);
  assert.deepEqual([...removedRefs(new Map([['p0', marks]]))], ['9R']);
  // brought back (an undo restores the record as it was)
  const { ids, before } = markChanges(withAction(marks, comment, { removed: false }, 500), marks);
  assert.ok(ids.includes('pdf:9R') && before);
});

test('undoing the first action on a comment leaves a tombstone, and the next action builds on it with a newer time', () => {
  const [comment] = commentsOf(viewport, [ann({ id: '9R', contentsObj: { str: 'original' } })]);
  const done = withAction([], comment, { status: 'Completed' }, 100);
  const { ids, before } = markChanges([], done);
  const undone = restoreMarks(done, ids, before, 200);
  assert.equal(applyActions(comment, undone).status, null);
  const again = withAction(undone, comment, { text: 'x' }, 150);
  assert.ok(again[0].u > undone[0].u, 'beats the tombstone when synced');
  assert.equal(again[0].del, undefined);
  assert.equal(applyActions(comment, mergeMarks(undone, again)).text, 'x');
});

test('records are not things on the page: not listed as shapes, not hit', () => {
  const [comment] = commentsOf(viewport, [ann({ id: '9R', contentsObj: { str: 'o' } })]);
  const sticky = newSticky({ x: 50, y: 60, note: 'hello', author: 'zeki' });
  assert.equal(sticky.type, 'nt');
  assert.deepEqual(sticky.rects, [[50, 60, 22, 22]]);
  const marks = [...withAction([], comment, { status: 'Completed' }), newReply(comment, 'r', 'z'), sticky];
  assert.deepEqual(shapeMarks(marks).map((m) => m.id), [sticky.id]);
  assert.equal(hitMark(marks, 60, 70).id, sticky.id);
  assert.equal(hitMark(marks, 400, 400), null);
});

test('a comment is hit on its marker or on what it comments on', () => {
  const comments = commentsOf(viewport, [ann({ id: '1R', rect: [100, 800, 200, 820], contentsObj: { str: 'a' } })]);
  const [bx, by] = badgeRect(comments[0]);
  assert.equal(hitComment(comments, bx + 8, by + 8)?.ref, '1R', 'its marker');
  assert.equal(hitComment(comments, 150, 190)?.ref, '1R', 'the highlighted text');
  assert.equal(hitComment(comments, 600, 600), null);
  assert.equal(hitComment([], 1, 1), null);
});

test('only file references can be found again in the file', () => {
  assert.ok(isFileRef('12R') && isFileRef('12R3'));
  for (const bad of ['annot_p0_1', 'R12', '', undefined]) assert.equal(isFileRef(bad), false, String(bad));
});

test('a page\'s comments are read once; a page that has some says so when they arrive', async () => {
  const loaded = [];
  let reads = 0;
  const pdf = {
    getPage: async (n) => {
      reads++;
      if (n === 3) throw new Error('damaged');
      return { getViewport: () => viewport, getAnnotations: async () => (n === 1 ? [ann({ contentsObj: { str: 'c' } })] : []) };
    },
  };
  const index = new CommentIndex(pdf, { onLoad: (i) => loaded.push(i) });
  assert.equal(index.peek(0), undefined);
  await Promise.all([index.load(0), index.load(0), index.load(1), index.load(2)]);
  assert.equal(reads, 3);
  assert.equal(index.peek(0).length, 1);
  assert.deepEqual(index.peek(2), []);
  assert.deepEqual(loaded, [0]);
});

// ----- saving a copy: what was done is in the file, readable by any PDF reader ---------------------------------------------

test('a saved copy carries the reply, the status, the edited words and the sticky note; a deleted comment is gone', async () => {
  const { bytes, highlightRef, stickyRef } = await commentedPdf();
  const [page] = await readAnnotations(bytes);
  const comments = commentsOf(page.viewport, page.annotations);
  const hl = comments.find((c) => c.ref === highlightRef);
  const sticky = comments.find((c) => c.ref === stickyRef);

  let marks = withAction([], hl, { status: 'None', author: 'zeki' }); // reopened
  marks = withAction(marks, hl, { text: 'Edited: the opening — ışık' });
  marks = [...marks, newReply(hl, 'Agreed — çok iyi', 'zeki')];
  marks = withAction(marks, sticky, { removed: true });
  marks = [...marks, newSticky({ x: 300, y: 400, color: '#8ce99a', author: 'zeki', note: 'My own note' })];

  const out = await exportAnnotatedPdf({
    pdfBytes: bytes,
    pages: buildPages(1, [[1, 595, 842]], null),
    annotations: new Map([['p0', { ink: { elements: [], files: {} }, marks }]]),
    transformFor: async () => ({ convert: (x, y) => page.viewport.convertToPdfPoint(x, y) }),
    author: 'zeki',
  });

  const [again] = await readAnnotations(out);
  const saved = commentsOf(again.viewport, again.annotations);
  assert.deepEqual(saved.map((c) => c.text).sort(), ['Edited: the opening — ışık', 'My own note'], 'the deleted sticky note is gone');
  const edited = saved.find((c) => c.ref === highlightRef);
  assert.equal(edited.status, null, 'reopened: the newer status wins over "Completed"');
  assert.deepEqual(edited.replies.map((r) => [r.author, r.text]), [['Bob', 'Looks right to me'], ['zeki', 'Agreed — çok iyi']]);
  const own = saved.find((c) => c.text === 'My own note');
  assert.equal(own.subtype, 'Text');
  assert.equal(own.author, 'zeki');
  // where it was put (page-local px)
  assert.ok(Math.abs(own.rects[0][0] - 300) < 1.5 && Math.abs(own.rects[0][1] - 400) < 1.5, JSON.stringify(own.rects));
  // nothing is left pointing at the removed note
  assert.ok(!again.annotations.some((a) => a.id === stickyRef || a.inReplyTo === stickyRef));
});

test('resolving a comment is read back as resolved; a copy without any action keeps the file\'s comments as they were', async () => {
  const { bytes, stickyRef } = await commentedPdf();
  const [page] = await readAnnotations(bytes);
  const sticky = commentsOf(page.viewport, page.annotations).find((c) => c.ref === stickyRef);
  const exportWith = (marks) =>
    exportAnnotatedPdf({
      pdfBytes: bytes,
      pages: buildPages(1, [[1, 595, 842]], null),
      annotations: new Map([['p0', { ink: { elements: [], files: {} }, marks }]]),
      transformFor: async () => ({ convert: (x, y) => page.viewport.convertToPdfPoint(x, y) }),
      author: 'zeki',
    });
  const [resolved] = await readAnnotations(await exportWith(withAction([], sticky, { status: 'Completed' })));
  assert.equal(commentsOf(resolved.viewport, resolved.annotations).find((c) => c.ref === stickyRef).status, 'Completed');
  const [untouched] = await readAnnotations(await exportWith([]));
  assert.deepEqual(commentsOf(untouched.viewport, untouched.annotations).map((c) => c.text), commentsOf(page.viewport, page.annotations).map((c) => c.text));
});
