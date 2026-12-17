// The pure part of the continuous scroll of an EPUB (epubFlow.js): which chapter comes next, which one is under a line, where a
// share of the whole book falls, how much of a chapter the screen covers. No DOM, so it is tested without a browser.

const linear = (section) => section?.linear !== 'no';

/** The nearest chapter after (dir = 1) or before (dir = -1) `index` that belongs to the reading order, or null at either end. */
export function adjacentIndex(sections, index, dir) {
  for (let i = index + dir; i >= 0 && i < sections.length; i += dir) if (linear(sections[i])) return i;
  return null;
}

/** The chapter at a line: the last one whose top is at or above it (the first one when the line is above them all).
 *  `tops`: [{ index, top }] in reading order. null when there are none. */
export function chapterAtLine(tops, line) {
  let at = tops[0];
  for (const t of tops) {
    if (t.top <= line) at = t;
    else break;
  }
  return at ? at.index : null;
}

/** Where a share (0–1) of the whole book is: [chapter index, share of that chapter]. `fractions`: foliate's cumulative share at the
 *  start of every chapter, plus 1 at the end (so `sections.length + 1` numbers). Chapters that hold no text are skipped. */
export function sectionAt(fractions, sections, f) {
  const first = Math.max(0, sections.findIndex(linear));
  let last = sections.length - 1;
  while (last > 0 && !linear(sections[last])) last -= 1;
  if (!(f > 0) || fractions.length < 2) return [first, 0];
  if (f >= 1) return [last, 1];
  let index = fractions.findIndex((x) => x > f) - 1;
  if (index < 0) return [first, 0];
  const span = (i) => fractions[i + 1] - fractions[i];
  while (index < sections.length - 1 && !(span(index) > 0)) index += 1;
  const share = span(index) > 0 ? (f - fractions[index]) / span(index) : 0;
  return [index, Math.min(1, Math.max(0, share))];
}

/** What foliate wants to know about "where the screen is" in a chapter: the share of the chapter above the top of the screen, and the
 *  share the screen itself covers (never past the end of the chapter). Heights in the same unit. */
export function screenShare({ screenTop, screenHeight, chapterTop, chapterHeight }) {
  if (!(chapterHeight > 0)) return { fraction: 0, size: 0 };
  const fraction = Math.min(1, Math.max(0, (screenTop - chapterTop) / chapterHeight));
  const size = Math.min(1 - fraction, Math.max(0, screenHeight / chapterHeight));
  return { fraction, size };
}

/** Whether a chapter is within `reach` px of the screen (it is kept) or far from it (its view is let go). */
export function nearScreen({ top, height }, { scrollTop, viewHeight }, reach) {
  return top + height >= scrollTop - reach && top <= scrollTop + viewHeight + reach;
}

/** Which chapters the screen needs next. `loaded`: [{ index, top, height }] in order (only those that are on screen and ready).
 *  Returns { next, prev }: the chapter to add after the last / before the first, or null when nothing is needed on that side.
 *  A side is needed while the loaded text reaches less than `reach` px beyond the screen, and always for the neighbour of the
 *  chapter being read (`ref`), so that the next one is already there when the reader gets to it. */
export function neededChapters({ sections, loaded, ref, scrollTop, viewHeight, reach }) {
  if (!loaded.length) return { next: null, prev: null };
  const first = loaded[0];
  const last = loaded[loaded.length - 1];
  const after = adjacentIndex(sections, last.index, 1);
  const before = adjacentIndex(sections, first.index, -1);
  const below = last.top + last.height - (scrollTop + viewHeight);
  const above = scrollTop - first.top;
  return {
    next: after !== null && (below < reach || last.index <= ref) ? after : null,
    prev: before !== null && (above < reach || first.index >= ref) ? before : null,
  };
}
