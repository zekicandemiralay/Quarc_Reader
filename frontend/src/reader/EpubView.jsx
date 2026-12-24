import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import 'foliate-js/view.js'; // defines <foliate-view>
import { Overlayer } from 'foliate-js/overlayer.js';
import { openBook } from '../lib/epub';
import { openExternal } from '../lib/openExternal';
import { safeUrl } from './pdfLinks';
import { History } from './history';
import { mergeMarks, updateMark, deleteMark, activeMarks, markChanges, restoreMarks } from './marks';
import { newEpubMark, sectionKey, sectionIndexOf } from './epubMarks';
import { epubCss, EPUB_PAPER, EPUB_DESK } from './epubStyles';
import { textureUrl, edgeShadow } from './paperTexture';
import { EpubFlow } from './epubFlow';
import SelectionBar from './SelectionBar';
import MarkPopover from './MarkPopover';

// The reading surface of an EPUB. foliate-js does the book (the chapters as pages of HTML in a frame, one at a time, flowing
// in columns; CFIs; search; an overlay for highlights); this component is what the app adds around it. The scrolled reading is one
// run through the whole book, chapters as sheets on a desk like a PDF's pages (epubFlow.js, made of several foliate views); the
// book (page) reading is foliate's own view. Which one is on follows the reading style, and a change builds the other where the
// reader is (the CFI of the last move).
//
//  - the paper and the text size and spacing (epubStyles.js),
//  - where the reader is (a CFI, reported on every move) and where it opens,
//  - highlights, underlines, strike-throughs and notes on the text: chosen from a selection, drawn in foliate-js' overlay, kept
//    per chapter as marks (epubMarks.js) that save, sync and undo like a PDF's,
//  - links (a web address leaves the app, anything else is the book's own), the keys and the wheel at the end of a chapter.
//
// The book's chapters are web pages and may carry scripts: the page's Content-Security-Policy (vite.config.js) refuses them.

const INK = { elements: [], files: {} }; // an EPUB has no free ink, but its marks live in the same rows as a PDF's
const SAVE_MS = 700;
const WHEEL_PAST_END = 140; // px of wheel past the end of a chapter that turn to the next one
const DRAW = { hl: Overlayer.highlight, ul: Overlayer.underline, st: Overlayer.strikethrough };

export default forwardRef(function EpubView(
  { blob, mode, paper, texture = 'plain', textStyle, pageTurn = 'swipe', initialCfi, marks: initialMarks, readOnly = false, onSavePage, onRelocate, onReady, onError, onMarksChange, onTap, onFind },
  ref
) {
  const hostRef = useRef(null);
  const containerRef = useRef(null);
  const viewRef = useRef(null);
  const bookRef = useRef(null);
  const marksRef = useRef(null);
  if (marksRef.current === null) marksRef.current = new Map([...(initialMarks || new Map())].map(([k, v]) => [k, v?.marks ?? v ?? []]));
  const historyRef = useRef(null);
  if (historyRef.current === null) historyRef.current = new History();
  const history = historyRef.current;
  const dirty = useRef(new Set());
  const saveTimer = useRef(null);
  const [, setTick] = useState(0);
  const [selection, setSelection] = useState(null); // { index, cfi, text, anchor }
  const [markPop, setMarkPop] = useState(null); // { key, mark, anchor }
  const [book, setBook] = useState(null); // the opened book (foliate's), once there is one
  const lastCfi = useRef(null); // where the reader is: what a rebuilt view opens at
  const reported = useRef(false); // `onReady` is told once, not at every rebuild
  // 'flow' = the continuous scroll; 'book' = pages (foliate's own view); 'scroll' = foliate's own scrolled view, for a book that has
  // fixed pages (a comic, a magazine), which the continuous scroll does not lay out
  const engine = mode === 'book' ? 'book' : book?.rendition?.layout === 'pre-paginated' ? 'scroll' : 'flow';

  // The latest props, for the handlers that live as long as the book is open.
  const live = useRef({});
  live.current = { mode, paper, texture, textStyle, pageTurn, onRelocate, onSavePage, onMarksChange, onTap, onFind, readOnly };
  const lastMarkTap = useRef(0);
  const selectionRef = useRef(null);
  selectionRef.current = selection;

  // ----- marks: stored, drawn, undone ---------------------------------------------------------------------------------

  const flush = () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    for (const key of dirty.current) live.current.onSavePage?.(key, { ink: INK, marks: marksRef.current.get(key) || [] });
    dirty.current.clear();
  };
  const scheduleSave = () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, SAVE_MS);
  };

  const isLoaded = (index) => (viewRef.current?.renderer?.getContents?.() || []).some((c) => c.index === index);
  const annotationOf = (m) => ({ value: m.cfi, color: m.color, type: m.type, id: m.id });

  // Draws the marks of one chapter in the overlay (only a chapter that is loaded has one). `before`: the list it replaces, so
  // that what is gone from the new one is taken off the page.
  async function redraw(key, before) {
    const view = viewRef.current;
    const index = sectionIndexOf(key);
    if (!view || index === null || !isLoaded(index)) return;
    const now = activeMarks(marksRef.current.get(key));
    for (const m of activeMarks(before)) if (m.cfi && !now.some((n) => n.cfi === m.cfi)) await view.deleteAnnotation(annotationOf(m)).catch(() => {});
    for (const m of now) if (m.cfi) await view.addAnnotation(annotationOf(m)).catch(() => {});
  }

  // The one way marks change: the chapter's list is replaced, the overlay follows, it is saved, and it is a step to undo.
  function writeMarks(key, next, { record = true } = {}) {
    const before = marksRef.current.get(key) || [];
    marksRef.current.set(key, next);
    dirty.current.add(key);
    scheduleSave();
    redraw(key, before);
    live.current.onMarksChange?.(key, next);
    setTick((n) => n + 1);
    if (!record) return;
    const { ids, before: was, after: now } = markChanges(before, next);
    if (!ids.length) return;
    const apply = (snapshot) => writeMarks(key, restoreMarks(marksRef.current.get(key) || [], ids, snapshot), { record: false });
    history.record({ undo: () => apply(was), redo: () => apply(now) });
  }
  const editMarks = (key, next) => (live.current.readOnly ? null : writeMarks(key, next));

  // ----- selection -> a mark -------------------------------------------------------------------------------------------

  // Where a range of a chapter's text is, in the coordinates of the reader (the chapter is in a frame of its own).
  function anchorOf(doc, range) {
    const frame = doc?.defaultView?.frameElement?.getBoundingClientRect();
    const r = range.getBoundingClientRect();
    if (!frame) return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    return { left: r.left + frame.left, right: r.right + frame.left, top: r.top + frame.top, bottom: r.bottom + frame.top };
  }

  function readSelection(doc, index) {
    const sel = doc.getSelection?.();
    const typing = containerRef.current?.ownerDocument.activeElement?.closest?.('[data-selection-bar], [data-overlay]');
    if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) {
      if (!typing) setSelection(null); // (the note field of the bar takes the focus, and the selection with it: keep what was chosen)
      return;
    }
    const range = sel.getRangeAt(0);
    setMarkPop(null);
    setSelection({ index, cfi: viewRef.current.getCFI(index, range), text: sel.toString(), anchor: anchorOf(doc, range) });
  }

  function markSelection(type, color, note) {
    const sel = selectionRef.current;
    if (!sel) return;
    const key = sectionKey(sel.index);
    const list = marksRef.current.get(key) || [];
    // The overlay keeps one drawing per CFI: the same words marked again change the mark that is there.
    const same = activeMarks(list).find((m) => m.cfi === sel.cfi);
    editMarks(key, same ? updateMark(list, same.id, { type, color, ...(note ? { note } : {}) }) : [...list, newEpubMark({ cfi: sel.cfi, text: sel.text, type, color, note })]);
    clearSelection();
  }

  function clearSelection() {
    for (const c of viewRef.current?.renderer?.getContents?.() || []) c.doc?.getSelection?.()?.removeAllRanges();
    setSelection(null);
  }

  function copySelection() {
    const sel = selectionRef.current;
    if (sel) navigator.clipboard?.writeText(sel.text).catch(() => {});
    clearSelection();
  }

  // ----- the book ------------------------------------------------------------------------------------------------------

  const applyLayout = () => {
    const r = viewRef.current?.renderer;
    if (!r) return;
    r.setAttribute('flow', live.current.mode === 'book' ? 'paginated' : 'scrolled');
    r.setAttribute('margin', '60px'); // (the bars of the screen float over this much at the top and bottom)
    r.setAttribute('gap', '6%');
  };
  const applyStyle = () => {
    const view = viewRef.current;
    if (!view) return;
    const { paper: p, texture: grain, textStyle: t } = live.current;
    // (the continuous scroll: sheets on a desk, each with its own paper layer)
    view.setLook?.({ sheet: (EPUB_PAPER[p] || EPUB_PAPER.white).bg, desk: EPUB_DESK[p] || EPUB_DESK.white, tile: textureUrl(grain), edge: edgeShadow(grain) });
    view.renderer?.setStyles?.(epubCss({ paper: p, ...t }));
  };

  // The view: foliate's own for pages (and a book of fixed pages), the continuous scroll otherwise. Built once the book is open, and
  // again when the reading style changes (where the reader is — the CFI of the last move — is kept).
  useEffect(() => {
    if (!book) return undefined;
    let cancelled = false;
    const host = hostRef.current;
    const flowing = engine === 'flow';
    const view = flowing ? new EpubFlow() : document.createElement('foliate-view');
    if (flowing) host.append(view.element);
    else {
      view.style.cssText = 'display:block;width:100%;height:100%';
      host.append(view);
    }
    viewRef.current = view;

    const onKey = (e) => handleKey(e);
    const cleanups = [];

    view.addEventListener('relocate', (e) => {
      const { fraction, cfi, section, tocItem, location, range } = e.detail;
      if (cfi) lastCfi.current = cfi;
      live.current.onRelocate?.({ fraction, cfi, index: section?.current ?? 0, sections: section?.total ?? 0, tocItem, location, range });
    });
    view.addEventListener('create-overlay', (e) => {
      const key = sectionKey(e.detail.index);
      for (const m of activeMarks(marksRef.current.get(key))) if (m.cfi) view.addAnnotation(annotationOf(m)).catch(() => {});
    });
    view.addEventListener('draw-annotation', (e) => {
      const { draw, annotation } = e.detail;
      draw(DRAW[annotation.type] || Overlayer.highlight, { color: annotation.color, width: 2 });
    });
    view.addEventListener('show-annotation', (e) => {
      const { value, index, range } = e.detail;
      const key = sectionKey(index);
      const mark = activeMarks(marksRef.current.get(key)).find((m) => m.cfi === value);
      const doc = range?.startContainer?.ownerDocument; // (the continuous scroll has several chapters on screen: the mark's own)
      if (!mark || !doc) return;
      if (doc.getSelection?.()?.toString().trim()) return; // a drag that ended on a mark is a selection, not a tap on the mark
      lastMarkTap.current = Date.now();
      const a = anchorOf(doc, range);
      setSelection(null);
      setMarkPop({ key, mark, anchor: { x: (a.left + a.right) / 2, y: a.bottom } });
    });
    view.addEventListener('external-link', (e) => {
      e.preventDefault(); // never the browser's own way: a web address leaves the app through openExternal, anything else is ignored
      const url = safeUrl(e.detail.href);
      if (url) openExternal(url);
    });
    view.addEventListener('load', (e) => {
      const { doc, index } = e.detail;
      let timer;
      const onSelectionChange = () => {
        clearTimeout(timer);
        timer = setTimeout(() => readSelection(doc, index), 280);
      };
      doc.addEventListener('selectionchange', onSelectionChange);
      doc.addEventListener('keydown', onKey);
      // A tap on the page: in book mode the edges turn it (Settings → Reading → turning pages), anything else is the owner's
      // (it shows or hides the bars). Not a link, not the end of a selection, not a tap that opened a mark.
      doc.addEventListener('click', (ce) => {
        if (ce.defaultPrevented || ce.button || ce.target?.closest?.('a[href]')) return;
        if (doc.getSelection?.()?.toString().trim()) return;
        const frame = doc.defaultView?.frameElement?.getBoundingClientRect();
        const host = containerRef.current?.getBoundingClientRect();
        if (!frame || !host?.width) return;
        const at = (frame.left + ce.clientX - host.left) / host.width;
        setTimeout(() => {
          if (Date.now() - lastMarkTap.current < 400) return;
          const { mode: m, pageTurn: turn } = live.current;
          if (m === 'book' && turn !== 'swipe' && (at < 0.2 || at > 0.8)) return at < 0.2 ? view.goLeft() : view.goRight();
          if (ce.pointerType !== 'mouse') live.current.onTap?.(); // (a mouse click does not hide the bars: it is for selecting)
        }, 0);
      });
      if (flowing) return; // (the continuous scroll has no edge between chapters)
      let acc = 0;
      let accTimer;
      // In foliate's own scrolled layout (a book of fixed pages), scrolling on past the end of a chapter turns to the next one (and back
      // at the top): there is no other edge between chapters, and a wheel does not press a "next" button.
      doc.addEventListener(
        'wheel',
        (we) => {
          const r = view.renderer;
          if (live.current.mode !== 'scroll' || !r || we.ctrlKey) return;
          const down = we.deltaY > 0;
          const atEnd = r.end >= r.viewSize - 2;
          const atStart = r.start <= 2;
          if ((down && atEnd) || (!down && atStart)) {
            acc += we.deltaY;
            clearTimeout(accTimer);
            accTimer = setTimeout(() => (acc = 0), 350);
            if (Math.abs(acc) > WHEEL_PAST_END) {
              acc = 0;
              down ? view.next() : view.prev();
            }
          } else acc = 0;
        },
        { passive: true }
      );
    });

    window.addEventListener('keydown', onKey, true);
    cleanups.push(() => window.removeEventListener('keydown', onKey, true));

    (async () => {
      try {
        await view.open(book);
        if (cancelled) return;
        applyLayout();
        applyStyle();
        const place = lastCfi.current || initialCfi || null;
        try {
          await view.init({ lastLocation: place, showTextStart: !place });
        } catch (err) {
          console.warn('[Quarc Reader] could not return to the saved place, opening at the start', err);
          await view.init({ lastLocation: null, showTextStart: true });
        }
        if (!cancelled && !reported.current) {
          reported.current = true;
          onReady?.({ book, toc: book.toc || [], metadata: book.metadata, dir: book.dir });
        }
      } catch (err) {
        if (!cancelled) onError?.(err);
      }
    })();

    return () => {
      cancelled = true;
      flush();
      for (const c of cleanups) c();
      try {
        view.close();
      } catch {
        /* never opened */
      }
      view.remove();
      if (viewRef.current === view) viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, engine]);

  // The book itself (declared after the view, so that on the way out the view is closed before the book is let go).
  useEffect(() => {
    let cancelled = false;
    reported.current = false;
    lastCfi.current = null;
    (async () => {
      try {
        const opened = await openBook(blob);
        if (cancelled) {
          opened.destroy?.();
          return;
        }
        bookRef.current = opened;
        setBook(opened);
      } catch (err) {
        if (!cancelled) onError?.(err);
      }
    })();
    return () => {
      cancelled = true;
      bookRef.current?.destroy?.();
      bookRef.current = null;
      setBook(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob]);

  // the look of the page follows the settings
  useEffect(applyStyle, [paper, texture, textStyle?.fontSize, textStyle?.spacing, textStyle?.justify]);

  // ----- keys: turn the page; undo and redo ------------------------------------------------------------------------------

  function handleKey(e) {
    if (e.defaultPrevented || e.altKey) return;
    const target = e.target;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"], [data-overlay], [role="dialog"]')) return;
    // (a focused button or link keeps its own Space and Enter; the arrows and PageUp/Down still turn the page: a button that was just
    // clicked keeps the focus)
    if ((e.key === ' ' || e.key === 'Enter') && target?.closest?.('button, a[href], [role="button"]')) return;
    const view = viewRef.current;
    if (!view) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'f') {
        // (from inside a chapter the browser's own find would open, and it cannot see into the frame as one book)
        e.preventDefault();
        e.stopImmediatePropagation();
        live.current.onFind?.();
        return;
      }
      if (live.current.readOnly) return;
      if ((k === 'z' && !e.shiftKey) || (k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        e.stopImmediatePropagation();
        (k === 'y' || e.shiftKey ? history.redo() : history.undo()).catch(() => {});
      }
      return;
    }
    const book = live.current.mode === 'book';
    switch (e.key) {
      case 'ArrowRight':
        if (book) view.goRight();
        break;
      case 'ArrowLeft':
        if (book) view.goLeft();
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        // (the continuous scroll moves by itself only when something in the reader's own page has the focus: here it is asked)
        if (view.scrollLines) {
          e.preventDefault();
          view.scrollLines(e.key === 'ArrowDown' ? 1 : -1);
        }
        break;
      case 'PageDown':
        view.next();
        break;
      case 'PageUp':
        view.prev();
        break;
      case ' ':
        e.preventDefault();
        e.shiftKey ? view.prev() : view.next();
        break;
      case 'Home':
        view.goToFraction(0);
        break;
      case 'End':
        view.goToFraction(1);
        break;
      case 'Escape':
        setSelection(null);
        setMarkPop(null);
        break;
      default:
    }
  }

  // ----- the owner's handle ------------------------------------------------------------------------------------------------

  useImperativeHandle(ref, () => ({
    next: () => viewRef.current?.next(),
    prev: () => viewRef.current?.prev(),
    goTo: (target) => viewRef.current?.goTo(target),
    goToFraction: (f) => viewRef.current?.goToFraction(f),
    search: (opts) => viewRef.current?.search(opts),
    clearSearch: () => viewRef.current?.clearSearch(),
    getCFI: (index, range) => viewRef.current?.getCFI(index, range),
    marks: () => marksRef.current,
    flush,
    undo: () => history.undo(),
    redo: () => history.redo(),
    recordOp: (op) => history.record(op), // a step of the owner's own (a bookmark) joins the one timeline
    selectionText: () => selectionRef.current?.text || '',
    // Another device changed these chapters: merge them in.
    applyRemote(rows) {
      for (const [key, row] of rows) {
        const before = marksRef.current.get(key) || [];
        const merged = mergeMarks(before, row.marks);
        marksRef.current.set(key, merged);
        if (JSON.stringify(merged) !== JSON.stringify(row.marks || [])) dirty.current.add(key);
        redraw(key, before);
        live.current.onMarksChange?.(key, merged);
      }
      if (dirty.current.size) scheduleSave();
      setTick((n) => n + 1);
    },
    updateMark: (key, id, patch) => editMarks(key, updateMark(marksRef.current.get(key) || [], id, patch)),
    removeMark: (key, id) => {
      editMarks(key, deleteMark(marksRef.current.get(key) || [], id));
      setMarkPop(null);
    },
    // Goes to a mark and shows it.
    showMark: (mark) => viewRef.current?.goTo(mark.cfi),
  }));

  const bg = (EPUB_PAPER[paper] || EPUB_PAPER.white).bg; // (a short chapter does not fill the screen: the rest is the same sheet)

  return (
    <div ref={containerRef} data-testid="epub-view" className="absolute inset-0 overflow-hidden" style={{ backgroundColor: bg }}>
      <div ref={hostRef} className="absolute inset-0" />
      {/* one page at a time (and fixed pages): the screen is the sheet, so the paper lies over all of it. The continuous scroll gives
          each of its sheets a layer of its own, which moves with it. */}
      {engine !== 'flow' && texture !== 'plain' && (
        <div data-testid="epub-paper" className="pointer-events-none absolute inset-0" style={{ backgroundImage: textureUrl(texture), backgroundSize: '384px 384px', boxShadow: edgeShadow(texture) }} />
      )}
      {selection && !readOnly && (
        <SelectionBar anchor={selection.anchor} container={containerRef.current} defaultColor={undefined} onMark={markSelection} onCopy={copySelection} onClose={clearSelection} />
      )}
      {markPop && (
        <MarkPopover
          key={markPop.mark.id}
          mark={markPop.mark}
          anchor={markPop.anchor}
          container={containerRef.current}
          readOnly={readOnly}
          onChange={(patch) => {
            const next = updateMark(marksRef.current.get(markPop.key) || [], markPop.mark.id, patch);
            editMarks(markPop.key, next);
            setMarkPop((p) => (p ? { ...p, mark: next.find((m) => m.id === p.mark.id) || p.mark } : p));
          }}
          onDelete={() => {
            editMarks(markPop.key, deleteMark(marksRef.current.get(markPop.key) || [], markPop.mark.id));
            setMarkPop(null);
          }}
          onClose={() => setMarkPop(null)}
        />
      )}
    </div>
  );
});
