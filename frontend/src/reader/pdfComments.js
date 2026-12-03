// Comments that are already IN a PDF — sticky notes and commented highlights made in Acrobat, a browser or another reader, with their
// replies and review status — and what this app lets you do with them.
//
// Reading: pdf.js reports every annotation of a page (`getAnnotations({ intent: 'any' })`: replies and status entries are usually
// flagged "hidden", so the display intent would leave them out). `commentsOf` turns that list into threads, in page-local px.
//
// Acting: the PDF is never changed in the library. What you do is kept as items in the page's marks list (they sync and undo like
// highlights), and "Save PDF" writes them into the copy (exportPdf.js):
//   { id: 'pdf:<ref>', u, type: 'pdf', ref, refs, rects: [], status?, text?, removed? }   status / edited text / deleted
//   { id, u, type: 'reply', ref, rects: [], text, author, date, del? }                    a reply you wrote
// (`rects: []` so that older versions of the app, which know nothing of these, draw and hit nothing.)

import { PX_PER_PT } from './geometry.js';
import { linkRect } from './pdfLinks.js';
import { activeMarks } from './marks.js';

// The annotation types that carry a comment. (Popups only show another annotation's text; links and form fields are not comments.)
const COMMENT_SUBTYPES = new Set(['Text', 'FreeText', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Ink', 'Stamp', 'Caret']);
const TEXT_MARKUP = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly']);
export const STATES = ['Accepted', 'Rejected', 'Cancelled', 'Completed']; // review states shown (and "None" = open)

// A PDF reference as pdf.js writes it: "12R" (object 12) or "12R2" (generation 2). Anything else cannot be found again in the file.
export const isFileRef = (ref) => /^\d+R\d*$/.test(String(ref || ''));

// "D:YYYYMMDDHHmmSSOHH'mm'" -> ms since 1970, or null.
export function parsePdfDate(value) {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(String(value || ''));
  if (!m) return null;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', sign, oh = '00', om = '00'] = m;
  let t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (sign === '+' || sign === '-') t -= (sign === '+' ? 1 : -1) * (+oh * 60 + +om) * 60000;
  return Number.isFinite(t) ? t : null;
}

const hex = (color) => (color && color.length >= 3 ? `#${[0, 1, 2].map((i) => color[i].toString(16).padStart(2, '0')).join('')}` : null);
const textOf = (a) => (a.contentsObj?.str || '').trim();
const authorOf = (a) => (a.titleObj?.str || '').trim();
const dateOf = (a) => parsePdfDate(a.modificationDate) ?? parsePdfDate(a.creationDate);

// The page-local rectangles of an annotation: one per line for text markup (its quad points), else its rectangle.
function rectsOf(viewport, a) {
  const q = a.quadPoints;
  if (q && q.length >= 8) {
    const out = [];
    for (let i = 0; i + 8 <= q.length; i += 8) {
      const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]];
      const ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]];
      const r = linkRect(viewport, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      if (r) out.push(r);
    }
    if (out.length) return out;
  }
  const r = linkRect(viewport, a.rect);
  return r ? [r] : [];
}

// This app's own "Save PDF" writes a highlight with a note as a highlight AND a sticky note with the same words at its end (so that
// every reader shows it). Read back, that is one comment, not two.
function isTwin(sticky, markup) {
  if (sticky.subtype !== 'Text' || !TEXT_MARKUP.has(markup.subtype) || !sticky.text || sticky.text !== markup.text || !markup.rects.length) return false;
  const [x, y, w] = markup.rects[markup.rects.length - 1];
  const [sx, sy] = sticky.rects[0] || [Infinity, Infinity];
  return Math.abs(sx - (x + w)) < 40 && Math.abs(sy - y) < 40;
}

// The comments of one page: threads, each with where it is, who wrote what and when, replies and status.
//   { ref, refs (every annotation of the thread, to hide or remove it as a whole), subtype, rects, color, author, date, text,
//     replies: [{ ref, author, date, text }], status: 'Completed' | ... | null }
export function commentsOf(viewport, annotations) {
  const all = (annotations || []).filter((a) => a?.id && COMMENT_SUBTYPES.has(a.subtype));
  const byId = new Map(all.map((a) => [a.id, a]));
  const rootOf = (a) => {
    const seen = new Set([a.id]);
    let cur = a;
    while (cur.inReplyTo && byId.has(cur.inReplyTo) && !seen.has(cur.inReplyTo)) {
      cur = byId.get(cur.inReplyTo);
      seen.add(cur.id);
    }
    return cur;
  };

  const threads = new Map();
  for (const a of all) {
    if (a.inReplyTo && byId.has(a.inReplyTo)) continue; // not a root
    threads.set(a.id, { ref: a.id, refs: [a.id], subtype: a.subtype, rects: rectsOf(viewport, a), color: hex(a.color), author: authorOf(a), date: dateOf(a), text: textOf(a), replies: [], status: null, statusDate: -1 });
  }
  for (const a of all) {
    if (!a.inReplyTo || !byId.has(a.inReplyTo)) continue;
    const thread = threads.get(rootOf(a).id);
    if (!thread) continue;
    thread.refs.push(a.id);
    if (a.replyType === 'Group') {
      thread.rects.push(...rectsOf(viewport, a)); // part of the same comment (a "replace this text" is a strike-through + a caret)
    } else if (a.state && a.stateModel === 'Review') {
      const at = dateOf(a) ?? 0;
      if (at >= thread.statusDate) {
        thread.status = STATES.includes(a.state) ? a.state : null;
        thread.statusDate = at;
      }
    } else if (!a.stateModel) {
      if (textOf(a)) thread.replies.push({ ref: a.id, author: authorOf(a), date: dateOf(a), text: textOf(a) });
    }
  }

  const list = [...threads.values()];
  const dropped = new Set();
  for (const sticky of list) {
    const markup = list.find((m) => m !== sticky && !dropped.has(m.ref) && isTwin(sticky, m));
    if (!markup) continue;
    markup.refs.push(...sticky.refs);
    markup.replies.push(...sticky.replies);
    markup.status = markup.status || sticky.status;
    dropped.add(sticky.ref);
  }

  return list
    .filter((c) => !dropped.has(c.ref) && c.rects.length && (c.text || c.replies.length || c.status || c.subtype === 'Text' || c.subtype === 'FreeText'))
    .map(({ statusDate, ...c }) => ({ ...c, replies: c.replies.sort((a, b) => (a.date ?? 0) - (b.date ?? 0)) })) // eslint-disable-line no-unused-vars
    .sort((a, b) => a.rects[0][1] - b.rects[0][1] || a.rects[0][0] - b.rects[0][0]);
}

// ----- what was done to them (items in the page's marks) -----------------------------------------------------------------------

const recordId = (ref) => `pdf:${ref}`;

// A comment as it is now: the file's, with this library's actions on top.
export function applyActions(comment, pageMarks) {
  const live = activeMarks(pageMarks);
  const record = live.find((m) => m.type === 'pdf' && m.ref === comment.ref);
  const mine = live.filter((m) => m.type === 'reply' && m.ref === comment.ref).sort((a, b) => (a.date ?? 0) - (b.date ?? 0));
  return {
    ...comment,
    text: record?.text ?? comment.text,
    edited: record?.text !== undefined,
    status: record?.status !== undefined ? (record.status === 'None' ? null : record.status) : comment.status,
    removed: !!record?.removed,
    replies: [...comment.replies, ...mine.map((m) => ({ id: m.id, author: m.author, date: m.date, text: m.text, own: true }))],
  };
}

export const visibleComments = (comments, pageMarks) => (comments || []).map((c) => applyActions(c, pageMarks)).filter((c) => !c.removed);

// The page's marks with an action (status / text / removed) on a comment added or updated.
export function withAction(pageMarks, comment, patch, now = Date.now()) {
  const id = recordId(comment.ref);
  const list = pageMarks || [];
  const prev = list.find((m) => m.id === id);
  const { del, ...kept } = prev || {}; // eslint-disable-line no-unused-vars
  const record = { ...kept, id, type: 'pdf', ref: comment.ref, refs: comment.refs, rects: [], ...patch, u: Math.max(now, (prev?.u || 0) + 1) };
  return prev ? list.map((m) => (m.id === id ? record : m)) : [...list, record];
}

export function newReply(comment, text, author) {
  const now = Date.now();
  return { id: crypto.randomUUID(), u: now, type: 'reply', ref: comment.ref, rects: [], text: text.slice(0, 4000), author, date: now };
}

// Every annotation of the file that a deleted comment covers (they are not drawn, and left out of a saved copy).
export function removedRefs(marksByPage) {
  const out = new Set();
  for (const marks of marksByPage.values()) {
    for (const m of activeMarks(marks)) if (m.type === 'pdf' && m.removed) for (const r of m.refs || [m.ref]) if (isFileRef(r)) out.add(r);
  }
  return out;
}

// ----- drawing and hitting ------------------------------------------------------------------------------------------------------

export const BADGE = 16; // page-local px

// Where a comment's marker sits: at the end of its last line (for a sticky note, on the note itself).
export function badgeRect(comment) {
  const [x, y, w] = comment.rects[comment.rects.length - 1];
  return comment.subtype === 'Text' ? [x, y, BADGE, BADGE] : [x + w + 2, y - BADGE / 3, BADGE, BADGE];
}

// The comment under a page-local point: its marker or what it comments on (the last one drawn wins).
export function hitComment(comments, x, y, pad = 3) {
  const inside = ([rx, ry, rw, rh]) => x >= rx - pad && x <= rx + rw + pad && y >= ry - pad && y <= ry + rh + pad;
  for (let i = (comments?.length || 0) - 1; i >= 0; i--) if (inside(badgeRect(comments[i]))) return comments[i];
  for (let i = (comments?.length || 0) - 1; i >= 0; i--) if (comments[i].rects.some(inside)) return comments[i];
  return null;
}

// Every page's comments, read once. `peek` answers at once (undefined until read).
export class CommentIndex {
  constructor(pdf, { onLoad } = {}) {
    this.pdf = pdf;
    this.onLoad = onLoad || (() => {});
    this.reading = new Map();
    this.ready = new Map();
    this.disposed = false;
  }

  peek(index) {
    return this.ready.get(index);
  }

  load(index) {
    let p = this.reading.get(index);
    if (!p) {
      p = (async () => {
        const page = await this.pdf.getPage(index + 1);
        const annotations = await page.getAnnotations({ intent: 'any' });
        return commentsOf(page.getViewport({ scale: PX_PER_PT }), annotations);
      })().catch(() => []);
      this.reading.set(index, p);
      p.then((comments) => {
        if (this.disposed) return;
        this.ready.set(index, comments);
        if (comments.length) this.onLoad(index);
      });
    }
    return p;
  }

  dispose() {
    this.disposed = true;
    this.reading.clear();
    this.ready.clear();
  }
}
