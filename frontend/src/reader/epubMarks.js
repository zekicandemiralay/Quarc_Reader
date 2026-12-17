// What is kept on an EPUB: highlights, underlines, strike-throughs and notes on the text, and bookmarks. A book reflows, so none
// of it can be a rectangle on a page: it is anchored in the text by a CFI (the standard way to point into an EPUB), and stored the
// way a PDF's marks are — per chapter ("section", page key `s<index>`), merged by id, deleted as tombstones — which is how it
// syncs and undoes like everything else (marks.js, history.js). `rects: []` on every mark so that an older version of the app,
// which draws what has rects, draws nothing for them.
//
//   { id, u, type: 'hl' | 'ul' | 'st', color, cfi, text, note?, rects: [], del? }
//   bookmark: { id, u, cfi, label, fraction, del? }       (in the document's `bookmarks`, like a PDF's)

import { compare, collapse } from 'foliate-js/epubcfi.js';
import { MARK_COLORS } from './marks.js';

export const sectionKey = (index) => `s${index}`;
export const sectionIndexOf = (key) => {
  const m = /^s(\d+)$/.exec(String(key || ''));
  return m ? Number(m[1]) : null;
};

export function newEpubMark({ cfi, text = '', type = 'hl', color = MARK_COLORS[0], note = '' }) {
  return { id: crypto.randomUUID(), u: Date.now(), type, color, cfi, text: String(text).replace(/\s+/g, ' ').trim().slice(0, 2000), rects: [], ...(note ? { note } : {}) };
}

// In reading order. (CFIs compare by where they point in the text.)
export function byPosition(a, b) {
  try {
    return compare(a.cfi, b.cfi);
  } catch {
    return 0; // a CFI that cannot be read (damaged, or from some other program) must not take the whole list down
  }
}

// The marks of a book as one list, in reading order: [{ key, index, mark }].
export function allMarks(marksByKey) {
  const out = [];
  for (const [key, list] of marksByKey) {
    const index = sectionIndexOf(key);
    if (index === null) continue;
    for (const mark of list || []) if (!mark.del && mark.cfi) out.push({ key, index, mark });
  }
  return out.sort((a, b) => a.index - b.index || byPosition(a.mark, b.mark));
}

export function newBookmark({ cfi, label = '', fraction = 0 }) {
  return { id: crypto.randomUUID(), u: Date.now(), cfi, label: String(label).slice(0, 200), fraction };
}

// Is there a bookmark in the part of the book that is on screen (a range CFI: its start and its end)? The first one, or undefined.
export function bookmarkIn(bookmarks, rangeCfi) {
  if (!rangeCfi) return undefined;
  let start;
  let end;
  try {
    start = collapse(rangeCfi);
    end = collapse(rangeCfi, true);
  } catch {
    return undefined;
  }
  return (bookmarks || []).find((b) => {
    if (b.del || !b.cfi) return false;
    try {
      return compare(b.cfi, start) >= 0 && compare(b.cfi, end) <= 0;
    } catch {
      return false;
    }
  });
}
