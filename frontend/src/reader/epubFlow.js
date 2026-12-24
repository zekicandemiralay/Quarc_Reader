import 'foliate-js/view.js'; // defines <foliate-view>
import { adjacentIndex, chapterAtLine, sectionAt, screenShare, nearScreen, neededChapters } from './epubFlowMath';

// The scrolled reading of an EPUB as ONE run, the way a PDF's pages are: the chapters lie one under the other as sheets on a desk, with
// a gap between them, and scrolling goes on from the end of one into the start of the next.
//
// foliate-js shows a single chapter at a time (its paginator is one frame), so this keeps a few foliate views — a pool — each showing one
// chapter at its full height, with nothing to scroll inside it, in a scroller of its own. The chapters around the one being read are
// loaded, those far away are let go (their view is reused). What the book says about where we are — the CFI, the progress, the chapter
// in the contents — is still foliate's: one more view that shows nothing works it out from what is at the top of the screen.
//
// It looks like a foliate view to its owner (EpubView): the same events (relocate, load, create-overlay, draw-annotation,
// show-annotation, external-link) and the same calls (goTo, goToFraction, next, prev, addAnnotation, search, …).
// The pure parts are in epubFlowMath.js.

const GAP = 22; // px of desk between two chapters
const POOL = 6; // views that exist at most
const MARGIN = 60; // the title bar and the bar below float over this much of the sheet (the paginator's own margin)
const SHEET_MAX = 900; // the widest sheet, px
const REACH = 1.2; // screens of loaded text wanted beyond the screen
const SETTLE_MS = 160;
const RELOCATE_MS = 350;
const SEARCH_PREFIX = 'foliate-search:'; // foliate's own name for the marks of a search

const SHEET = `width:min(100%,${SHEET_MAX}px);flex:0 0 auto;position:relative;background:var(--flow-sheet,#fff);box-shadow:0 1px 2px rgba(0,0,0,.18),0 8px 24px rgba(0,0,0,.12);`;
const HIDDEN = 'position:absolute;top:0;left:50%;transform:translateX(-50%);visibility:hidden;'; // loading: in the stack, out of the flow
// A view that is let go waits out of the way, but laid out: a frame that is display:none has no layout, and the chapter it still holds
// (foliate does not load the same chapter again) would come back with a size of nothing.
// The paper's texture and the shading of its edges, over a sheet (and the chapter in it): it moves with the paper and takes no clicks.
const PAPER_LAYER = 'position:absolute;inset:0;z-index:1;pointer-events:none;background-image:var(--paper-tile,none);background-size:384px 384px;box-shadow:var(--paper-edge,none);';
const PARKED = 'position:fixed;top:-100000px;left:0;width:900px;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';

const div = (css) => {
  const el = document.createElement('div');
  el.style.cssText = css;
  return el;
};

// The text position (a node and an offset) under a point of a chapter, looking for a line of text from y on in the direction `dir`.
function caretAt(doc, x, y, dir) {
  const height = doc.documentElement.getBoundingClientRect().height;
  for (let k = 0; k < 14; k += 1) {
    const py = Math.min(Math.max(1, y + dir * k * 8), Math.max(1, height - 1));
    let node = null;
    let offset = 0;
    if (doc.caretPositionFromPoint) {
      const p = doc.caretPositionFromPoint(x, py);
      node = p?.offsetNode;
      offset = p?.offset ?? 0;
    } else if (doc.caretRangeFromPoint) {
      const r = doc.caretRangeFromPoint(x, py);
      node = r?.startContainer;
      offset = r?.startOffset ?? 0;
    }
    if (node && node.nodeType === 3 && node.parentElement?.closest('body')) return { node, offset };
  }
  return null;
}

// The first rectangle of a range or an element that has a size (a collapsed range has none: it is widened by a character).
function rectOf(a) {
  try {
    let r = a;
    if (a.collapsed) {
      const { endContainer: c, endOffset: o } = a;
      if (c.nodeType === 1) r = c.childNodes[o] ?? c;
      else {
        r = a.cloneRange();
        if (o + 1 <= c.length) r.setEnd(c, o + 1);
        else if (o > 0) r.setStart(c, o - 1);
        else r = c.parentNode;
      }
    }
    const rects = r.getClientRects?.();
    if (!rects) return null;
    return Array.from(rects).find((x) => x.width > 0 && x.height > 0) || null;
  } catch {
    return null;
  }
}

export class EpubFlow extends EventTarget {
  constructor() {
    super();
    this.element = div('position:absolute;inset:0;');
    this.scroller = div(
      'position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;overflow-anchor:none;scrollbar-width:none;background:var(--flow-desk,#ddd);'
    );
    this.scroller.className = 'epub-flow';
    this.stack = div(`position:relative;display:flex;flex-direction:column;align-items:center;gap:${GAP}px;padding:12px 0;min-height:100%;box-sizing:border-box;`);
    const style = document.createElement('style');
    // (the scroll bar would show the part of the book that is loaded, not the book: the way through it is the bar of the screen)
    style.textContent = '.epub-flow::-webkit-scrollbar{display:none}.epub-flow foliate-view::part(container){overflow:hidden}';
    // (what follows the last chapter of the book: desk enough for that chapter to reach the top of the screen — a short last chapter
    // that was chosen in the contents would otherwise show the end of the one before it, with itself at the bottom)
    this.tail = div('flex:0 0 auto;height:0;');
    this.stack.append(this.tail);
    this.scroller.append(this.stack);
    this.element.append(style, this.scroller);

    this.slots = []; // the pool
    this.active = []; // the slots that show a chapter (or are loading one), in reading order
    this.creating = 0;
    this.nav = 0; // bumped by every jump: what an older jump was doing is dropped
    this.hits = new Map(); // chapter index → the marks of the search that is shown
    this.styles = '';
    this.anchor = null; // the text at the top of the screen and where it was: what a reflow puts back
    this.reflowing = false;
    this.ownAt = 0;
    this.userAt = 0;
    this.lastRelocate = 0;
    this.sections = [];
    this.fractions = [];

    // What the owner may call on `renderer` (the foliate renderer of a single chapter has more: this is what EpubView uses).
    this.renderer = {
      getContents: () => this.contents(),
      setStyles: (css) => this.setStyles(css),
      setAttribute: () => {},
    };

    this.scroller.addEventListener('scroll', () => this.onScroll(), { passive: true });
    this.width = 0;
    this.widthObserver = new ResizeObserver(() => {
      const w = this.scroller.clientWidth;
      if (w !== this.width) {
        this.width = w;
        this.reflowSoon();
      }
      this.layoutTail();
    });
    this.widthObserver.observe(this.scroller);
  }

  // ----- the look ---------------------------------------------------------------------------------------------------------

  /** The colour of the sheets (the paper) and of the desk they lie on. */
  setLook({ sheet, desk, tile = 'none', edge = 'none' }) {
    this.element.style.setProperty('--flow-sheet', sheet);
    this.element.style.setProperty('--flow-desk', desk);
    this.element.style.setProperty('--paper-tile', tile);
    this.element.style.setProperty('--paper-edge', edge);
  }

  setStyles(css) {
    this.styles = css;
    if (!this.reflowing) this.captureAnchor();
    for (const s of this.slots) {
      try {
        s.view.renderer?.setStyles?.(css);
      } catch {
        /* a view that never showed anything */
      }
    }
    this.reflowSoon();
  }

  // ----- the book ----------------------------------------------------------------------------------------------------------

  async open(book) {
    this.book = book;
    this.sections = book.sections || [];
    this.model = document.createElement('foliate-view'); // never shown: it only knows the book (CFIs, progress, contents, search)
    await this.model.open(book);
    // (what foliate works out is for the chapter at the top of the screen; the progress shown is how far the bottom of the screen has got)
    this.model.addEventListener('relocate', (e) =>
      this.dispatchEvent(new CustomEvent('relocate', { detail: { ...e.detail, fraction: this.endFraction ?? e.detail.fraction } }))
    );
    this.fractions = this.model.getSectionFractions();
  }

  async init({ lastLocation, showTextStart } = {}) {
    const resolved = lastLocation ? this.model.resolveNavigation(lastLocation) : null;
    if (resolved) return this.show(resolved);
    const landmark = this.book.landmarks?.find((m) => m.type?.includes('bodymatter') || m.type?.includes('text'))?.href;
    const start = landmark ?? Math.max(0, this.sections.findIndex((s) => s.linear !== 'no'));
    if (showTextStart === false) return this.show({ index: 0 });
    return this.goTo(start);
  }

  getCFI(index, range) {
    return this.model.getCFI(index, range);
  }

  async goTo(target) {
    const resolved = this.model.resolveNavigation(target);
    if (!resolved || !(resolved.index >= 0 && resolved.index < this.sections.length)) return undefined;
    await this.show(resolved);
    return resolved;
  }

  async goToFraction(f) {
    const [index, anchor] = sectionAt(this.fractions, this.sections, f);
    await this.show({ index, anchor });
  }

  // A screen down / up (what the page keys and the arrows of the bottom bar do); the chapters follow on by themselves.
  next() {
    this.scroller.scrollBy({ top: Math.max(80, this.scroller.clientHeight - 90), behavior: 'smooth' });
  }

  prev() {
    this.scroller.scrollBy({ top: -Math.max(80, this.scroller.clientHeight - 90), behavior: 'smooth' });
  }

  goLeft() {
    return this.book?.dir === 'rtl' ? this.next() : this.prev();
  }

  goRight() {
    return this.book?.dir === 'rtl' ? this.prev() : this.next();
  }

  scrollLines(n) {
    this.scroller.scrollBy({ top: n * 56 });
  }

  // ----- annotations and search (broadcast: only the view that shows the chapter of an annotation draws it) ------------------

  addAnnotation(annotation, remove) {
    return Promise.all(this.slots.filter((s) => s.index !== null).map((s) => s.view.addAnnotation(annotation, remove)));
  }

  deleteAnnotation(annotation) {
    return this.addAnnotation(annotation, true);
  }

  async *search(opts) {
    this.clearSearch();
    for await (const r of this.model.search(opts)) {
      if (r?.subitems) {
        for (const { cfi } of r.subitems) {
          const index = this.model.resolveNavigation(cfi)?.index;
          if (index == null) continue;
          const item = { value: SEARCH_PREFIX + cfi };
          if (!this.hits.has(index)) this.hits.set(index, []);
          this.hits.get(index).push(item);
          this.addAnnotation(item).catch(() => {});
        }
      }
      yield r;
    }
  }

  clearSearch() {
    this.model?.clearSearch();
    for (const list of this.hits.values()) for (const item of list) this.addAnnotation(item, true).catch(() => {});
    this.hits = new Map();
  }

  contents() {
    const out = [];
    for (const s of this.active) {
      if (!s.ready) continue;
      const c = s.view.renderer?.getContents?.()[0];
      if (c) out.push(c);
    }
    return out;
  }

  // ----- the pool of views -------------------------------------------------------------------------------------------------

  async makeSlot() {
    const view = document.createElement('foliate-view');
    view.style.cssText = 'display:block;width:100%;height:100vh;';
    const wrap = div(SHEET + PARKED);
    const paper = div(PAPER_LAYER);
    paper.className = 'epub-paper';
    wrap.append(view, paper);
    const slot = { view, wrap, index: null, height: 0, ready: false, token: 0, ro: null, loading: null };
    const forward = (name) => view.addEventListener(name, (e) => this.dispatchEvent(new CustomEvent(name, { detail: e.detail })));
    forward('load');
    forward('draw-annotation');
    forward('show-annotation');
    view.addEventListener('create-overlay', (e) => {
      this.dispatchEvent(new CustomEvent('create-overlay', { detail: e.detail }));
      for (const item of this.hits.get(e.detail.index) || []) view.addAnnotation(item).catch(() => {});
    });
    view.addEventListener('external-link', (e) => {
      const ev = new CustomEvent('external-link', { detail: e.detail, cancelable: true });
      this.dispatchEvent(ev);
      if (ev.defaultPrevented) e.preventDefault();
    });
    // a link inside the book is for this reader to follow (a view that went to it by itself would stop showing its chapter)
    view.addEventListener('link', (e) => {
      e.preventDefault();
      this.goTo(e.detail.href).catch(() => {});
    });
    this.stack.insertBefore(wrap, this.tail);
    await view.open(this.book);
    const r = view.renderer;
    r.setAttribute('flow', 'scrolled');
    r.setAttribute('margin', `${MARGIN}px`);
    r.setAttribute('gap', '6%');
    if (this.styles) r.setStyles(this.styles);
    this.slots.push(slot);
    return slot;
  }

  // A free view, made when there are fewer than POOL; null when they are all showing something.
  async acquire() {
    const free = this.slots.find((s) => s.index === null);
    if (free) {
      free.index = -1; // (taken)
      return free;
    }
    if (this.slots.length + this.creating >= POOL) return null;
    this.creating += 1;
    try {
      const slot = await this.makeSlot();
      slot.index = -1;
      return slot;
    } finally {
      this.creating -= 1;
    }
  }

  // Shows chapter `index` in a view: it is put into the stack where it belongs, invisible and out of the flow, until it has its height.
  load(slot, index) {
    const token = ++slot.token;
    slot.index = index;
    slot.ready = false;
    slot.height = 0;
    slot.wrap.style.cssText = SHEET + HIDDEN;
    slot.wrap.dataset.chapter = String(index); // (what a test, or a look at the page, reads to know which sheet is which)
    const after = this.active.find((s) => s.index > index);
    this.stack.insertBefore(slot.wrap, after ? after.wrap : this.tail);
    this.active.push(slot);
    this.active.sort((a, b) => a.index - b.index);
    slot.loading = (async () => {
      try {
        await slot.view.renderer.goTo({ index });
      } catch (err) {
        console.warn('[Quarc Reader] could not load chapter', index, err);
      }
      if (slot.token !== token) return;
      this.reveal(slot);
    })();
    return slot.loading;
  }

  heightOf(slot) {
    try {
      const h = Math.ceil(slot.view.renderer.viewSize) + 1;
      return h > 1 ? h : 0;
    } catch {
      return 0; // a chapter that could not be loaded
    }
  }

  // What is above the chapter being read may change its height (a chapter loaded or let go above, a picture arriving): the text
  // that is being read must not move for it.
  keepRef(change) {
    const ref = this.reference();
    const y0 = ref ? ref.wrap.offsetTop : 0;
    const top0 = this.scroller.scrollTop;
    change();
    if (ref && ref.index !== null && ref.ready) {
      const d = ref.wrap.offsetTop - y0;
      // (an absolute place, not "so much more": when a tall chapter above is let go the browser first clamps the scroll to the shorter
      // stack, and "moving by" from there would land at the top of the book)
      if (d) this.moveTo(top0 + d);
    }
  }

  moveTo(top) {
    this.ownAt = performance.now();
    const room = this.scroller.scrollHeight - this.scroller.clientHeight;
    if (top > room) this.tail.style.height = `${this.tail.offsetHeight + top - room}px`; // (until the next layoutTail: a place below the end must exist)
    this.scroller.scrollTop = top;
  }

  moveBy(d) {
    this.moveTo(this.scroller.scrollTop + d);
  }

  // The desk after the last chapter of the book (see the constructor): only when that chapter is the last of the book and is on show.
  layoutTail() {
    const ready = this.ready();
    const last = ready[ready.length - 1];
    const isEnd = last && adjacentIndex(this.sections, last.index, 1) === null;
    this.tail.style.height = isEnd ? `${Math.max(0, this.scroller.clientHeight - last.wrap.offsetHeight - 40)}px` : '0px';
  }

  reveal(slot) {
    // (a view that is let go is hidden, and a hidden frame has no layout: when it is asked for the chapter it still holds, foliate does not
    // load it again, so its size is laid out afresh here)
    try {
      slot.view.renderer.render();
    } catch {
      /* a chapter that could not be loaded */
    }
    const h = this.heightOf(slot) || 120;
    this.keepRef(() => {
      slot.height = h;
      slot.view.style.height = `${h}px`;
      slot.ready = true;
      slot.wrap.style.cssText = SHEET;
    });
    this.layoutTail();
    this.watch(slot);
  }

  // A chapter grows or shrinks when a picture or a font arrives, or the width changes: its sheet follows.
  watch(slot) {
    slot.ro?.disconnect();
    const doc = slot.view.renderer?.getContents?.()[0]?.doc;
    if (!doc) return;
    let queued = false;
    slot.ro = new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        this.grew(slot);
      });
    });
    slot.ro.observe(doc.documentElement);
  }

  grew(slot) {
    if (!slot.ready || slot.index === null) return;
    const h = this.heightOf(slot);
    if (!h || Math.abs(h - slot.height) < 1) return;
    this.keepRef(() => {
      slot.height = h;
      slot.view.style.height = `${h}px`;
    });
    this.layoutTail();
    this.reflowSoon();
  }

  release(slot, { stay = false } = {}) {
    const doIt = () => {
      slot.token += 1;
      slot.ro?.disconnect();
      slot.ro = null;
      slot.wrap.style.cssText = SHEET + PARKED;
      delete slot.wrap.dataset.chapter;
      slot.index = null;
      slot.ready = false;
      slot.height = 0;
      this.active = this.active.filter((s) => s !== slot);
    };
    if (stay) doIt();
    else this.keepRef(doIt);
    this.layoutTail();
  }

  // ----- where the screen is -------------------------------------------------------------------------------------------------

  ready() {
    return this.active.filter((s) => s.ready);
  }

  // The chapter that is being read: the one under a line a little below the top of the screen.
  reference() {
    const line = this.scroller.scrollTop + MARGIN;
    const list = this.ready();
    const index = chapterAtLine(list.map((s) => ({ index: s.index, top: s.wrap.offsetTop })), line);
    return index === null ? null : list.find((s) => s.index === index);
  }

  doc(slot) {
    return slot.view.renderer?.getContents?.()[0]?.doc;
  }

  // Where the first line of text under the top of the screen starts: { node, offset } and the rectangles of the frame and the scroller.
  topPoint(slot) {
    const doc = this.doc(slot);
    const frame = doc?.defaultView?.frameElement;
    if (!doc || !frame) return null;
    const fr = frame.getBoundingClientRect();
    const sr = this.scroller.getBoundingClientRect();
    const x = Math.max(1, fr.width / 2);
    const at = caretAt(doc, x, sr.top + MARGIN - fr.top, 1);
    return at ? { ...at, doc, fr, sr, x } : null;
  }

  visibleRange(slot) {
    const p = this.topPoint(slot);
    if (!p) return null;
    const { doc, fr, sr, x } = p;
    const range = doc.createRange();
    range.setStart(p.node, p.offset);
    const end = caretAt(doc, x, sr.bottom - MARGIN - fr.top, -1);
    if (end) range.setEnd(end.node, end.offset);
    else range.collapse(true);
    return range;
  }

  // How far through the whole book the bottom edge of the screen is (the last screen of the book is 100 %, whatever the last chapter's size).
  fractionAtBottom() {
    const sr = this.scroller.getBoundingClientRect();
    let at = null;
    for (const s of this.ready()) {
      if (s.view.getBoundingClientRect().top <= sr.bottom) at = s;
      else break;
    }
    const from = at && this.fractions[at.index];
    const to = at && this.fractions[at.index + 1];
    if (!at || from == null || to == null) return null;
    try {
      const share = (sr.bottom - at.view.getBoundingClientRect().top) / at.view.renderer.viewSize;
      return from + Math.min(1, Math.max(0, share)) * (to - from);
    } catch {
      return null;
    }
  }

  emitRelocate() {
    const ref = this.reference();
    if (!ref) return;
    this.endFraction = this.fractionAtBottom();
    let viewSize;
    try {
      viewSize = ref.view.renderer.viewSize;
    } catch {
      return;
    }
    const sr = this.scroller.getBoundingClientRect();
    const { fraction, size } = screenShare({ screenTop: sr.top, screenHeight: sr.height, chapterTop: ref.view.getBoundingClientRect().top, chapterHeight: viewSize });
    const range = this.visibleRange(ref);
    this.lastRelocate = performance.now();
    // (foliate-view turns this into what its owner wants: the CFI, the progress through the book, the chapter of the contents)
    this.model.renderer.dispatchEvent(new CustomEvent('relocate', { detail: { reason: 'scroll', range, index: ref.index, fraction, size } }));
  }

  // The text at the top of the screen, and where it is on the screen: after a reflow (new text size, a new width) it goes back there.
  captureAnchor() {
    const ref = this.reference();
    const p = ref && this.topPoint(ref);
    if (!p) return;
    const range = p.doc.createRange();
    range.setStart(p.node, p.offset);
    range.collapse(true);
    const rect = rectOf(range);
    if (rect) this.anchor = { range, y: rect.top + p.fr.top - p.sr.top };
  }

  restoreAnchor() {
    // (the person has moved meanwhile: where they are now is the place to keep, not the one before)
    if (performance.now() - this.userAt < 250) {
      this.captureAnchor();
      return;
    }
    const a = this.anchor;
    if (!a) return;
    const rect = rectOf(a.range);
    const frame = a.range.startContainer.ownerDocument?.defaultView?.frameElement;
    if (!rect || !frame?.isConnected) return;
    const y = rect.top + frame.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top;
    if (Math.abs(y - a.y) > 1) this.moveBy(y - a.y);
  }

  // A reflow is under way until its text has stopped growing for a moment; during that time the anchor is not replaced by where the text
  // happens to be (a second size step, or a scroll that was only the view following its text, would otherwise lose the place).
  reflowSoon() {
    this.reflowing = true;
    clearTimeout(this.reflowTimer);
    this.reflowTimer = setTimeout(() => {
      this.reflowing = false;
      this.restoreAnchor();
    }, 180);
  }

  // ----- moving ------------------------------------------------------------------------------------------------------------

  // Goes to a place of the book: { index, anchor } (a share of the chapter, a range, an element or a function that finds one).
  async show({ index, anchor }) {
    const nav = ++this.nav;
    let slot = this.active.find((s) => s.index === index);
    if (!slot) {
      // a jump: what is loaded is let go, the chapter takes the stack alone
      for (const s of [...this.active]) this.release(s, { stay: true });
      slot = await this.acquire();
      if (!slot || nav !== this.nav) {
        if (slot) this.release(slot, { stay: true });
        return;
      }
      this.scroller.scrollTop = 0;
      await this.load(slot, index);
    } else if (!slot.ready) await slot.loading;
    if (nav !== this.nav || slot.index !== index) return;
    this.scrollToAnchor(slot, anchor);
    this.emitRelocate();
    this.captureAnchor();
    await this.fill();
  }

  scrollToAnchor(slot, anchor) {
    const sr = this.scroller.getBoundingClientRect();
    const top = slot.view.getBoundingClientRect().top - sr.top + this.scroller.scrollTop; // where the sheet starts in the scroller
    const doc = this.doc(slot);
    const a = typeof anchor === 'function' ? anchor(doc) : anchor;
    let y = top;
    if (a && typeof a === 'object') {
      const rect = rectOf(a);
      const frame = doc?.defaultView?.frameElement;
      if (rect && frame) y = frame.getBoundingClientRect().top - sr.top + this.scroller.scrollTop + rect.top - MARGIN;
    } else if (typeof a === 'number') {
      try {
        y = top + a * slot.view.renderer.viewSize;
      } catch {
        /* no size */
      }
    }
    this.ownAt = performance.now();
    this.scroller.scrollTop = Math.max(0, y);
  }

  // Loads the chapters the screen needs (the neighbours of the one being read, more while the text does not reach far enough) and
  // lets go of those that are far. One run at a time; a run asked for meanwhile goes on after it.
  fill() {
    if (this.filling) {
      this.again = true;
      return this.filling;
    }
    this.filling = (async () => {
      try {
        do {
          this.again = false;
          await this.fillOnce();
        } while (this.again);
      } finally {
        this.filling = null;
      }
    })();
    return this.filling;
  }

  async fillOnce() {
    const nav = this.nav;
    const view = { scrollTop: this.scroller.scrollTop, viewHeight: this.scroller.clientHeight };
    let ref = this.reference();
    if (!ref) return;
    const keep = new Set([ref.index, adjacentIndex(this.sections, ref.index, -1), adjacentIndex(this.sections, ref.index, 1)]);
    for (const s of this.ready()) {
      if (!keep.has(s.index) && !nearScreen({ top: s.wrap.offsetTop, height: s.wrap.offsetHeight }, view, REACH * view.viewHeight)) this.release(s);
    }
    for (let guard = 0; guard < POOL && nav === this.nav; guard += 1) {
      ref = this.reference();
      if (!ref) return;
      const loaded = this.ready().map((s) => ({ index: s.index, top: s.wrap.offsetTop, height: s.wrap.offsetHeight }));
      const need = neededChapters({ sections: this.sections, loaded, ref: ref.index, scrollTop: this.scroller.scrollTop, viewHeight: view.viewHeight, reach: REACH * view.viewHeight });
      const index = need.next ?? need.prev;
      if (index === null || this.active.some((s) => s.index === index)) return;
      const slot = await this.acquire();
      if (!slot) return;
      if (nav !== this.nav) {
        this.release(slot, { stay: true });
        return;
      }
      await this.load(slot, index);
    }
  }

  onScroll() {
    const now = performance.now();
    if (now - this.ownAt > 80) this.userAt = now;
    if (!this.fillQueued) {
      this.fillQueued = true;
      requestAnimationFrame(() => {
        this.fillQueued = false;
        this.fill().catch(() => {});
      });
    }
    if (now - this.lastRelocate > RELOCATE_MS) this.emitRelocate();
    clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.emitRelocate();
      if (!this.reflowing) this.captureAnchor();
      this.fill().catch(() => {});
    }, SETTLE_MS);
  }

  // ----- the end -----------------------------------------------------------------------------------------------------------

  close() {
    this.nav += 1;
    clearTimeout(this.idle);
    clearTimeout(this.reflowTimer);
    this.widthObserver.disconnect();
    for (const s of this.slots) {
      s.token += 1;
      s.ro?.disconnect();
      try {
        s.view.close();
      } catch {
        /* never showed anything */
      }
    }
    try {
      this.model?.close();
    } catch {
      /* never showed anything */
    }
    this.slots = [];
    this.active = [];
  }

  remove() {
    this.element.remove();
  }
}
