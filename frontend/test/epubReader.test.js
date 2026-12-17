// Run: npm test (from frontend/)
// Reading an EPUB: telling the file kinds apart, the look of the page, and the marks and bookmarks anchored in the text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindOfFile, looksLikeBook, isBookName, titleFromName } from '../src/lib/bookFile.js';
import { epubCss, stepFontSize, clampFontSize, clampSpacing, FONT_SIZES, EPUB_PAPER } from '../src/reader/epubStyles.js';
import { newEpubMark, allMarks, sectionKey, sectionIndexOf, newBookmark, bookmarkIn, byPosition } from '../src/reader/epubMarks.js';
import { mergeMarks, markChanges, restoreMarks, activeMarks, shapeMarks } from '../src/reader/marks.js';
import { describeBookError } from '../src/lib/pdfError.js';

const file = (bytes, name = 'x', type = '') => new File([Uint8Array.from(bytes)], name, { type });

test('a file is a PDF or an EPUB by what is in it, whatever it is called', async () => {
  assert.equal(await kindOfFile(file([0x50, 0x4b, 0x03, 0x04, 1, 2], 'book.epub')), 'epub');
  assert.equal(await kindOfFile(file([0x50, 0x4b, 0x03, 0x04], '1234.pdf')), 'epub', 'Android hands a copy named .pdf over, whatever it is');
  assert.equal(await kindOfFile(file([0x25, 0x50, 0x44, 0x46, 0x2d], 'paper.pdf')), 'pdf');
  assert.equal(await kindOfFile(file([0x20, 0x25, 0x50, 0x44, 0x46], 'odd.pdf')), 'pdf', 'a PDF with something before its header is still left to pdf.js');
  assert.equal(await kindOfFile(file([], 'empty.pdf')), 'pdf');
});

test('what the file picker and a drop let through', () => {
  assert.ok(looksLikeBook(file([1], 'a.pdf')) && looksLikeBook(file([1], 'a.EPUB')) && looksLikeBook(file([1], 'noname', 'application/epub+zip')) && looksLikeBook(file([1], 'noname', 'application/pdf')));
  assert.ok(!looksLikeBook(file([1], 'a.docx')) && !looksLikeBook(file([1], 'a.zip', 'application/zip')) && !looksLikeBook(null));
  assert.ok(isBookName('x.epub') && isBookName('x.PDF') && !isBookName('x.epub.txt'));
  assert.equal(titleFromName('Moby_Dick.epub'), 'Moby Dick');
  assert.equal(titleFromName('paper.PDF'), 'paper');
  assert.equal(titleFromName('.epub'), 'Untitled');
});

test('the page: the paper sets the colours, the text size and spacing come from the settings', () => {
  const sepia = epubCss({ paper: 'sepia', fontSize: 130, spacing: 1.7, justify: false });
  assert.ok(sepia.includes(EPUB_PAPER.sepia.bg) && sepia.includes(EPUB_PAPER.sepia.fg));
  assert.match(sepia, /font-size: 130% !important/);
  assert.match(sepia, /line-height: 1\.7 !important/);
  assert.match(sepia, /text-align: start/);
  assert.match(epubCss({ paper: 'white', justify: true }), /text-align: justify/);
  const dark = epubCss({ paper: 'dark' });
  assert.match(dark, /color-scheme: dark/);
  assert.ok(dark.includes(EPUB_PAPER.dark.bg) && dark.includes('filter: brightness'), 'pictures are dimmed on dark paper');
  assert.ok(!epubCss({ paper: 'white' }).includes('color: inherit !important'), 'on white the book keeps its own colours');
  assert.ok(epubCss({ paper: 'sepia' }).includes('color: inherit !important'), 'on sepia and dark the text must match the paper');
  assert.match(epubCss({ paper: 'nonsense' }), new RegExp(EPUB_PAPER.white.bg), 'an unknown paper is white');
});

test('text size moves in steps and never leaves the list; odd values snap to a step', () => {
  assert.equal(stepFontSize(100, 1), 115);
  assert.equal(stepFontSize(100, -1), 90);
  assert.equal(stepFontSize(FONT_SIZES[0], -1), FONT_SIZES[0]);
  assert.equal(stepFontSize(FONT_SIZES.at(-1), 1), FONT_SIZES.at(-1));
  assert.equal(clampFontSize('117'), 115);
  assert.equal(clampFontSize(undefined), 100);
  assert.equal(clampSpacing(1.6), 1.7);
  assert.equal(clampSpacing('x'), 1.5);
});

const CFI = { a: 'epubcfi(/6/4!/4/2/2,/1:0,/1:20)', b: 'epubcfi(/6/4!/4/2/6,/1:0,/1:9)', c: 'epubcfi(/6/8!/4/2/2,/1:3,/1:12)' };

test('a mark is anchored by its CFI, with no rectangles (older apps draw nothing), and listed in reading order', () => {
  const m = newEpubMark({ cfi: CFI.a, text: '  Call   me\nIshmael ', color: '#8ce99a', note: 'opening' });
  assert.equal(m.rects.length, 0);
  assert.equal(m.text, 'Call me Ishmael');
  assert.equal(m.note, 'opening');
  assert.equal(m.type, 'hl');
  assert.equal(newEpubMark({ cfi: CFI.a }).note, undefined);

  const first = newEpubMark({ cfi: CFI.a });
  const second = newEpubMark({ cfi: CFI.b });
  const later = newEpubMark({ cfi: CFI.c });
  const gone = { ...newEpubMark({ cfi: CFI.a }), del: true };
  const marks = new Map([
    ['s3', [later]],
    ['s1', [second, first, gone]],
    ['s9', [{ ...later, id: 'no-cfi', cfi: undefined }]],
    ['p4', [first]], // not a section of a book
  ]);
  assert.deepEqual(allMarks(marks).map((x) => [x.key, x.mark.id]), [['s1', first.id], ['s1', second.id], ['s3', later.id]]);
  assert.ok(byPosition(first, second) < 0 && byPosition(later, first) > 0);
  assert.equal(sectionKey(7), 's7');
  assert.equal(sectionIndexOf('s12'), 12);
  assert.equal(sectionIndexOf('p12'), null);
  assert.equal(sectionIndexOf('sx'), null);
});

test('a book\'s marks sync like a PDF\'s: merged by id, a deletion is a tombstone, an undo is a newer change', () => {
  const a = newEpubMark({ cfi: CFI.a, text: 'one' });
  const edited = { ...a, note: 'later', u: a.u + 100 };
  assert.equal(mergeMarks([a], [edited]).find((m) => m.id === a.id).note, 'later', 'the newer edit wins');
  assert.equal(mergeMarks([edited], [a]).find((m) => m.id === a.id).note, 'later', 'a stale copy never undoes it');
  const { ids, before } = markChanges([], [a]);
  const undone = restoreMarks([a], ids, before, a.u + 500);
  assert.equal(activeMarks(undone).length, 0);
  assert.equal(undone[0].del, true);
  assert.equal(shapeMarks([a]).length, 1, 'a mark of a book is a mark, not a record about a PDF comment');
});

test('a bookmark is "here" when it is in the part of the book on screen', () => {
  const b = newBookmark({ cfi: 'epubcfi(/6/4!/4/2/4/1:5)', label: 'Chapter 1', fraction: 0.1 });
  assert.equal(b.label, 'Chapter 1');
  const visible = 'epubcfi(/6/4!/4/2,/2/1:0,/10/1:30)'; // from the 1st to the 4th paragraph of that chapter
  assert.equal(bookmarkIn([b], visible)?.id, b.id);
  assert.equal(bookmarkIn([b], 'epubcfi(/6/4!/4/2,/12/1:0,/20/1:30)'), undefined, 'further on');
  assert.equal(bookmarkIn([b], 'epubcfi(/6/8!/4/2,/2/1:0,/10/1:30)'), undefined, 'another chapter');
  assert.equal(bookmarkIn([{ ...b, del: true }], visible), undefined, 'a removed bookmark is not there');
  assert.equal(bookmarkIn([b], undefined), undefined);
  assert.equal(bookmarkIn([b], 'not a cfi'), undefined);
  assert.equal(bookmarkIn(undefined, visible), undefined);
});

test('why a book would not open: the server\'s answer decides a download, a book that will not read is its own case', () => {
  const http = (status) => Object.assign(new Error(`download failed: ${status}`), { status });
  assert.equal(describeBookError(http(401), { stage: 'download' }).code, 'signin');
  assert.equal(describeBookError(http(403), { stage: 'download' }).code, 'signin');
  assert.equal(describeBookError(http(404), { stage: 'download' }).code, 'gone');
  assert.equal(describeBookError(http(502), { stage: 'download' }).code, 'server');
  assert.equal(describeBookError(new TypeError('Failed to fetch'), { stage: 'download', online: true }).code, 'network');
  assert.equal(describeBookError(new TypeError('Failed to fetch'), { stage: 'download', online: false }).code, 'offline');
  assert.equal(describeBookError(new Error('odd'), { stage: 'download' }).code, 'unknown');
  const damaged = describeBookError(new Error('Not a zip'), { stage: 'open', local: true });
  assert.equal(damaged.code, 'epub');
  assert.match(damaged.detail, /Not a zip/);
  assert.equal(describeBookError(http(500), { stage: 'open' }).code, 'epub', 'once the bytes are here, only the book itself can be at fault');
});

test('a mark with a CFI that cannot be read does not take the notes list down', () => {
  const good = { id: 'a', cfi: 'epubcfi(/6/4!/4/2/2/1:0)', del: false };
  const bad = { id: 'b', cfi: 'not a cfi at all' };
  const list = allMarks(new Map([['s1', [bad, good]]]));
  assert.equal(list.length, 2);
  assert.doesNotThrow(() => byPosition(bad, good));
});
