# Quarc Reader

A PDF reader with **pencil highlighting and note taking**, synced across devices through the Quarc server. Part of the
Quarc suite (see `../MIGRATION.md`); same conventions as Quarc Notes / Calendar: Express + SQLite backend, React + Vite +
Tailwind + Dexie + zustand + i18next (en/tr) frontend, nginx with the Tailscale cert, Capacitor Android, Tauri desktop,
the shared `quarc-auth` login (same `JWT_SECRET`). Ports: public **4008**, backend **3008**, dev backend **3908**.

Decisions made with the owner (don't re-litigate): PDF first, then EPUB (done: text highlights + notes only, no free ink);
a document is **local-only or synced, chosen per document and changeable later**; "Save PDF" keeps the original and
exports a copy, with an explicit **Replace in library** (original kept as `orig_sha256`, revertible); share links are
read-only for anyone who can reach the server, with a per-link choice of including annotations; note pages can be
inserted between PDF pages; **paper is sepia by default, with a book-grain texture** (the owner wants real page looks, not one flat colour), and **every opening asks scroll or book** (with a "remember my
choice" box; Settings → Reading → Reading style = Ask me / Scroll / Book is the default, and the View menu changes the
style for that reading only — it is not stored with the document). Adding the app to Quarc Store (SSO kit, catalog, `MIGRATION.md`) is the owner's own step —
leave `Quarc_Store` alone and leave the `// Store` hooks (authStore, MainActivity, manifest, updateCheck) as they are.

## Layout

```
backend/    Express + better-sqlite3. routes/{sync,files,shares}.js, services/{docStore,fileStore,merge}.js
frontend/   src/reader/*  the engine   src/lib/*  data layer   src/pages/*  screens   src/components/*  dialogs
desktop/    Tauri 2 (loads the server URL)        mobile/  Capacitor 6 Android (bundles the web build)
tests/      browser tests: real backend + production build + headless Chrome (tests/README.md)
```

## How it works (the parts that are easy to break)

- **Look and feel** (own identity, not Quarc Notes'): `tailwind.config.js` overrides `neutral` with a warm paper → aubergine
  scale (so the Store-kit components, which use `neutral-*`, restyle too), `accent` is the logo's violet, plus `surface`,
  `sepia`, a system-serif `font-serif` for titles, and `shadow-cover/float/soft`. The reader's chrome is `reader/Toolbar.jsx`
  (floating dock; Excalidraw's own toolbar/menus/footer are hidden by CSS in `ReaderCanvas`) and `reader/PageBar.jsx`
  (page counter + go-to slider + zoom); `INSETS` in `geometry.js` keeps pages clear of both. Library = "continue reading"
  hero + book-cover cards (generated cloth covers when there is no thumbnail).
- **Paper textures** (`reader/paperTexture.js`, pure + unit-tested; setting `paperTexture` `grain` (default) | `laid` | `linen` | `aged`
  | `plain`, per device, not per document): a seamless 512 px tile of grain/fibres/stains generated from a fixed seed (no image
  files) plus a shading at the sheet's edges, laid on with **ordinary alpha** (no blend mode, so it is cheap and identical on a canvas
  and in CSS). PDF: `drawPaper` draws it over each page and note page as a canvas pattern fixed to the page (moves and zooms with it).
  EPUB continuous scroll: every sheet has its own `.epub-paper` layer (above the chapter's frame, `pointer-events: none`), fed by the
  CSS variables `--paper-tile` / `--paper-edge` that `setLook` sets; book mode / fixed layout: one layer over the screen
  (`data-testid="epub-paper"`). **Never on dark paper** (`resolveTexture`), and never in Save PDF, snips or thumbnails. Line periods
  must divide `TILE` or the tile shows a seam (the unit test checks every texture's edges at full size). The harness's `testDefaults`
  injects `paperTexture: 'plain'` (pixel checks expect flat colour); scenario `texture` uses the real defaults. Picker:
  `TextureChoice` in `pages/Reader/ui.jsx` (View menus and Settings).
- **Reading style prompt:** `Reader.jsx` keeps a per-opening `sessionMode` (keyed by route id); `mode = sessionMode ??
  (readMode === 'ask' ? null : readMode)` and `ReaderCanvas` is not mounted until there is a mode (`ReadingStyleDialog`).
  Settings live in `localStorage` `quarc_reader_settings`; `settingsVersion` (3) resets old stored `readMode`/`paperMode`
  once (version < 2) and `fingerMode`/`penSeen` once (version < 3: the finger used to draw by default). `SharedView` never asks
  (local `mode` state; `'ask'` would be an invalid canvas mode). **A finger does not draw by default, and is closed again with every
  document that is opened:** the dock's Finger button is plain component state in `ReaderCanvas` (`fingerOn`, remounted per document
  by `key={doc.id}`), never stored; the setting `fingerMode` (`'scroll'` default | `'draw'`, Settings → Handwriting) only says how
  a reading *starts*. The old `'auto'` mode and `penSeen` are gone; palm rejection (`PALM_WINDOW_MS`) is what protects a hand
  resting next to a stylus when the finger is open. The harness stamps `settingsVersion: 3` — an older stamp would make the app
  drop the settings a test injects.
- **The reader is canvas-based.** Pages stack vertically in Excalidraw's scene coordinates (96 dpi px; a PDF point is
  4/3 px). Layers: paper canvas (PDF bitmaps) → marks canvas (highlights) → Excalidraw (ink) → overlay canvas (live stroke)
  → DOM text layers (selection, only when needed). `reader/geometry.js` is the pure layout/view math.
- **Ink is stored per page in page-local coordinates** (`reader/inkBuckets.js`): `x,y` relative to the page's own
  top-left, under page key `p<index>` (PDF page) or `n<id>` (inserted note page). The stack layout is only how pages are
  *shown*; inserting a page re-lays-out the scene (`relayout`) without touching stored ink. Versions are never changed by
  translation — merging relies on that.
- **Sync = Quarc Notes' protocol, finer grained.** Outbox entries `d:<docId>` (fields that changed) and
  `a:<docId>:<pageKey>` (one annotated page; content read from the `ann` row when pushing). The server merges, never
  overwrites: ink by Excalidraw `version`/`versionNonce`, marks/bookmarks/note pages by id + `u` timestamp with tombstones
  (`merge.js`, mirrored in `reader/marks.js`). **Deleting must be a tombstone** (`isDeleted` + bumped version, `del: true`) —
  an empty list does not propagate (see `library.clearedPage`). Reading position: the device that read last wins.
- **A `sync: 'local'` document must never produce an outbox entry or a request** (privacy guarantee, covered by a
  browser test). Every write path goes through `library.js`, which checks `doc.sync`.
- **PDF bytes** are content-addressed per user on the server (`files/<user>/<sha256>`), uploaded in 8 MB resumable chunks
  with hash verification, served with Range requests. From the server pdf.js is opened with `disableAutoFetch` +
  `disableStream` so only needed ranges are fetched; keeping a copy offline is an explicit/`autoCache` step.
- **Export** (`reader/exportPdf.js`, pure + unit-tested): ink/shapes → vector paths (same perfect-freehand outline as
  Excalidraw), text/images → Excalidraw rasterised PNG (injected), text marks → real `/Highlight|/Underline|/StrikeOut`
  annotations (+ `/Text` for notes), note pages → real pages with their ruling. Coordinates go through pdf.js'
  `viewport.convertToPdfPoint` so rotated/cropped pages work.
- **Find in text** (Ctrl/Cmd+F, F3 / Ctrl+G = next, Esc, plus a search button in the app bars): `reader/findText.js` is the pure part
  (`fold` = case + NFKD/NFKC + optional accent stripping + Turkish ı/İ + whitespace runs and soft hyphens, with a map back to the
  original index; page text = items joined with `\n` after `hasEOL`; `matchSegments`; hit numbering) and is unit-tested.
  `reader/findIndex.js` reads every page's text once (`getTextContent`, cached per accent setting) and `scanBook` counts hits,
  starting at the page being read so the first hit is known at once; `reader/useFind.js` is the controller (debounce, current
  hit, next/prev with wrap, "reveal when its page's text layer exists"); `FindBar.jsx` is the pill that replaces the tool dock
  while open. **Hits are drawn on the marks canvas** (`paper.js drawFinds`, violet, `finds` param of `drawMarks`) from
  rectangles that `TextLayerManager.findRects` measures on the page's own text-layer spans — so layers must exist
  (`textNeeded` includes `findOpen`) and a hit on a far page appears once the view has gone there. Counting (index) and showing
  (layer) fold the same text the same way, so "the 3rd hit on page 7" means the same thing in both; the index is never mapped to
  DOM offsets. Ctrl+F is caught on `window` in the capture phase (`stopImmediatePropagation`) — Excalidraw 0.18 has its own
  Ctrl+F canvas search that would otherwise open. Not done: words hyphenated over a line break, whole-word / regex, searching
  the whole library, turning a hit into a highlight. A synced document that was never downloaded is read in full by a search.
- **Screen stays on while reading** (`lib/keepAwake.js`, `lib/useKeepAwake.js`, `KeepAwakePlugin.java`; Settings → Reading → `keepAwake`,
  on by default): held while a document is open (Reader and shared view), not in the library, counted so several callers share
  one lock. Android uses the window flag `FLAG_KEEP_SCREEN_ON` through the plugin (the web API is not reliable in a WebView; a
  build without the plugin falls back to it); everywhere else the Screen Wake Lock API, which the browser drops when the page is
  hidden — it is requested again on `visibilitychange`, and the lock's `released` flag is checked as well as its `release` event.
- **Why a document would not open** (`lib/pdfError.js`, the Reader's error screen): pdf.js errors are classified — `signin`
  (401/403), `gone` (404), `server` (5xx), `network` (status 0), `offline`, `invalid`, `invalid-local`, `password` — each with its
  own message, the technical detail shown under it and `console.error`ed. A damaged *local* copy of a synced document is dropped
  automatically and the server's copy is opened; `cacheOffline` keeps a download only when its size (and, up to 150 MB, its
  SHA-256) matches the document's, so a cut-short download or an error page can never be stored as "the file".
- **Undo / redo is one timeline for everything** (`reader/history.js`, `inkDiff.js`, `marks.js` `markChanges`/`restoreMarks`; wired in
  `ReaderCanvas`: `editMarks`, `commitInkHistory`, `recordOp`). Ctrl/Cmd+Z, Ctrl+Shift+Z, Ctrl+Y (a window-capture `keydown`, skipped in
  text fields and dialogs), the dock buttons and the two-finger tap all go through it. **Excalidraw's own history is not used**: it only
  knows its drawing, has no hook for the host, and `relayout` has to clear it whenever a note page is inserted or deleted. A step is a
  `{undo(), redo()}` pair of closures (may be async; `History` runs them one after the other; one that throws is dropped).
  Where the steps come from: (1) **ink** — the scene is *watched*, not hooked: 250 ms after the last change (not while a pointer is down
  or an element is being dragged/edited) `diffScene` compares it with `inkLastRef` and the elements that differ are one step. Steps are
  kept **page-locally**, so one recorded before a note page was inserted above it still lands on its page; undo/redo are *forward*
  writes (version above anything seen; undoing a creation = a tombstone), so they sync like drawing does. Something that never lived
  (the pencil stroke that snapped to text) is not a step. `commitInkHistory(L)` takes the layout the **scene** is arranged in — the
  relayout effect passes `prev` (`layoutRef.current` is already the new one during that effect), otherwise everything below an inserted
  page looks "moved" and records a phantom step. Every place that rewrites the scene wholesale (`applyInk`, `applyRemote`, relayout)
  must re-baseline `inkLastRef` or its own change becomes a step. (2) **marks** (text highlights, underlines, notes, snap-to-text) — all
  changes go through `editMarks(edits, {coalesce})`; undo is `restoreMarks` = "make these marks what they were, *as of now*" (fresh `u`,
  an absent-before mark becomes a tombstone), never "put the old list back", because the merge keeps the newer `u`. Typing a note is one
  step (coalesced; recorded after a 700 ms pause, on close, or before the next action). (3) **document-level** things — note page
  inserted/deleted, bookmark toggled — are recorded by `Reader.jsx` with `canvasRef.current.recordOp({undo, redo})`; the closures re-read
  the doc from Dexie and tombstone/restore by id (`setNoteDeleted`, `setBookmarkDeleted`); a restored note page gets its ink back from
  `inkRef` in the relayout effect. (4) `history.batch(fn)` makes several records one step — the stylus eraser removes strokes *and*
  highlights in one swipe. Not undoable: reading position, settings, sync mode, Replace in library. The shared (read-only) view has none.
- **What a document opens with: the hand on a computer, the pen on a touch screen** (`lib/device.js` `startToolFor`, setting `startTool`
  `'auto'` | `'pen'` | `'hand'`, Settings → Handwriting). Auto = the desktop app, or a browser whose primary pointer is fine
  (not Android, and the primary pointer is not a finger: `!matchMedia('(pointer: coarse)')` — NOT `(pointer: fine)`: headless Chrome on the CI runner reports
  no pointer at all and would have been taken for a touch screen) → the Excalidraw `hand` tool; touch screens and the Android app → `freedraw` as always.
  `ReaderCanvas` reads it once (`startTool`) and has `readingRef` = `activeToolType === 'hand' && !textMode`: in that state
  `handlePointerDownCapture` treats the mouse, a stylus and a finger like the read-only shared view (`beginPan`: a drag moves the page —
  finger with inertia and the book-mode swipe — and a tap opens a link or double-taps to fit) instead of starting a stroke; the
  stylus's eraser button still erases. On mouse devices (`isMouseDevice`) the dock has a **Hand** button (`tool-hand`, before the pen;
  the Finger button then shows a fingerprint icon so there are not two hands). `chooseTool('hand')` is the Tools flyout's too.
  The eraser button and select-text mode remember what they borrowed the tool from (`toolBeforeEraser`, `toolBeforeText`) and give it
  back — leaving them must not turn the pen on. Anything new that has to work "whatever tool is in hand" must include `readingRef`
  (see `linksOn`). The harness's `testDefaults` injects `startTool: 'pen'` (nearly every scenario writes at once); only `hand` uses the
  real defaults. Headless Chrome is a "computer"; `setViewport({ isMobile: true, hasTouch: true })` makes it a coarse-pointer one.
- **Scroll bar (computers only)** (`reader/scrollbar.js` pure + unit-tested; element, `updateScrollbar`, `moveBar`, `barPointer*` in
  `ReaderCanvas`): a track and thumb at the right edge like a normal PDF reader's, shown when `mouseDevice` (desktop app, or a browser
  whose primary pointer is not a finger) and the chrome is visible. Scroll mode: the thumb is the share of the stack on screen
  (`stackProgress`, min 36 px), dragging maps back with `stackScrollY` + `clampView` + `applyView`, a click on the bare track grabs
  the thumb's middle (jump there). Book mode: a page slider (`bookProgress`/`bookPageAt`, `goToPage`), with a settle step 160 ms after
  release because a page change per drag step can leave the view one page behind. A tooltip "Page N / total" shows while held. It
  follows the view by writing to the DOM from `syncPaper` (never React state — that runs on every scroll frame). The element is
  `data-overlay` (so `handlePointerDownCapture` ignores it) and `data-scrollbar` (the up/move capture handlers return early for it).
  **Its colours follow the PAPER (`dark = paper === 'dark'`), never the app's `dark:` theme variants**: the bar sits on the page and
  the desk, and a dark app theme on sepia paper got a light thumb that was invisible (contrast 1.02). Light paper → a dark aubergine
  thumb, dark paper → a light one; scenario `barcolours` measures the real screen pixel under and over the thumb for six
  theme × paper combinations and requires 3:1 (needs a screenshot decode — the paper canvas itself is transparent at the edge
  and carries the dark-mode invert filter, so reading its pixels lies).
  Gotcha for tests: the tooltip must not carry `tabular-nums`, or the harness's `indicator()` (first `span.tabular-nums` that looks
  like `n / m`) reads the tooltip instead of the page counter.
- **Comments that are in the PDF, and sticky notes** (`reader/pdfComments.js` pure + `CommentIndex`, `CommentPopover.jsx`, `MarkPopover`
  for `nt`; `ReaderCanvas`: `commentsFor`, `tapTargetAt`/`openTarget`, `placeSticky`, `pdfComments`/`revealComment` on the handle).
  Reading: `getAnnotations({ intent: 'any' })` — `'display'` leaves out replies and status entries, which are flagged hidden.
  `commentsOf` builds threads (IRT replies; `State`/`StateModel Review` = status, newest wins; `RT Group` members belong to the parent;
  this app's own export writes a highlight note AND a sticky twin — folded into one). **The library PDF is never modified**: actions are
  mark items, so they sync and undo like everything else — `{id:'pdf:<ref>', type:'pdf', ref, refs, status?, text?, removed?}` and
  `{type:'reply', ref, text, author, date}`, both with `rects: []` (older app versions draw/hit nothing). `removed` is deliberately not
  `del`: tombstones are purged after 30 days and the comment would come back. Anything that treats marks as things on the page must use
  `shapeMarks` (not `activeMarks`). A deleted comment is also not drawn by pdf.js: `PdfRaster.setHidden` puts `noView` into
  `pdf.annotationStorage` and renders with `AnnotationMode.ENABLE_STORAGE` (snip too). Sticky notes are marks of type `nt` (rects = the
  icon), made by the dock's `tool-comment` (one tap = one note); a **draft is not stored until it has text** (so an empty one never
  exists and typing is one undo step). Popovers carry `data-overlay`, commit on unmount (a tap on the page closes them without a blur;
  `key` per mark), and with the pen in hand the tap that closes one writes nothing. Taps follow the link rules (`linksOn`). **Export**:
  replies → `/Text` with `/IRT` + `/RT /R`; status → a hidden `/Text` with `/State` + `/StateModel Review`; edits set `/Contents` (and
  drop `/RC`); removed → taken out with popups and replies; `nt` → `/Text` with an appearance. `T` = the signed-in user's name.
  Not done: FreeText is only shown/commented (its words on the page are not edited), attachments and audio notes are ignored, editing
  others' replies, filtering the list.
- **Links inside the PDF** (`reader/pdfLinks.js` pure + `LinkIndex`, `lib/openExternal.js`; wired in `ReaderCanvas`: `linksOn`, `linkAt`,
  `openLink`, `tapLink`, `updateLinkHover`): the page is canvas-drawn, so a link only works because we ask pdf.js for the page's
  `getAnnotations()` (once per page, for the pages on screen, from `syncPaper`; `LinkIndex.peek` answers synchronously so a tap never
  waits). Only `Link` annotations the reader can follow count: http/https/mailto (`safeUrl` — never `javascript:`/`file:`/`data:`),
  a destination (named or explicit; `destPageIndex` → layout page), or NextPage/PrevPage/FirstPage/LastPage; others are not links at
  all (so the pen draws on them). A **plain tap** opens one — `startStroke` remembers the link under the pointer-down in `d.tap` and the
  pointer-up drops the stroke (`cancelStroke`) when it moved ≤ `TAP_MOVE_TOLERANCE` within `LINK_TAP_MS`; a drag over the same words
  still draws. Same for a finger that scrolls (`handleTap`, before the book-mode edge turn), a shared link (read-only pan), and the
  text mode (`handleTextTap`, a highlight under the tap is opened first). Not with shapes/eraser/selection/snip (`linksOn`). Web links:
  Tauri `shell.open` or `window.open(_blank, noopener)`; an internal jump goes through `goToPage` and shows a toast with **Back**
  (restores the exact view in scroll mode). Mouse/pen hover outlines the link on the overlay canvas. Not done: the destination's
  scroll position inside the page (the page top is used), links in note pages (they have none), outline/bookmark panel. Android
  `window.open` and the Tauri `shell.open` path were not run on a device.
- **The eraser is ours, never Excalidraw's** (`canvas/eraser.js`, same file as Quarc Notes): Excalidraw's tests every element
  for every pen movement — over a second per movement at 10,000 strokes. The dock button still selects Excalidraw's `eraser`
  *tool*, but `handlePointerDownCapture` takes its pointers (`startErase(e, { tool: true })`): a grid of the elements built once
  per gesture, ink only, whole groups, one undo step; the stylus button also removes highlights. With fingers scrolling, a
  finger scrolls while the eraser is selected. **Touched strokes leave the screen while the pointer is still down**: `rubOut`
  punches them out of Excalidraw's static canvas (`destination-out`; the real delete waits for the lift). Don't mark them by
  drawing on the overlay canvas: it lies *under* Excalidraw's canvases, so a cover there is hidden by the very ink it covers
  (that shipped in v1.2.18/19). Test what is visible mid-gesture, not only after release. Related: `excalidrawPerf.js` edits Excalidraw's build so it doesn't walk every
  element on each redraw to find the selected ones (guarded by `test/excalidrawPerf.test.js` — check it after an upgrade).
- **Dock: eraser and colours** (`reader/Toolbar.jsx`, `ColorPanel.jsx`, `ColorPicker.jsx`, `lib/color.js`): the eraser is a dock
  button (pressing it again goes back to the pen/highlighter in `settings.tool`) and is not in the
  Tools flyout any more. The preset swatches stay inline in the dock (tests click `button[aria-label="#e03131"]`); the last circle
  (`color-more`) opens the *recent colours* — `penColorHistory` / `hlColorHistory` in the settings, newest first, 12 at most, one list
  per tool, pushed by `changePen` / `changeHighlighter` — and an in-app picker (saturation/brightness square, hue slider, hex box,
  EyeDropper where the browser has it). The picker commits on pointer-up / Enter / (keys) 600 ms after the last one, never per
  pixel, or a drag or a held arrow key would flood the history; the hex box commits only what was typed (leaving it after a drag
  must not add the colour the drag happened to be at).
- **Snip** (dock button `tool-snip`; `openSnip()` for the shared view's header): drag a rectangle on a page, move/resize it by its
  handles, then copy it as a picture, save it, or copy the words in it. `reader/snip.js` is the pure part (rect/handle/drag maths,
  `outputScale`, `pastedPictureSize`), `snipRender.js` redraws the region from the document at full sharpness (pdf.js with a
  `transform` offset, `paintMark` multiplied over it, ink/shapes/text/pictures by Excalidraw's `exportToCanvas`; always the page's
  own white paper, ink in its own colours) and `SnipBar.jsx` replaces the dock while on. The dimming and handles are drawn on a
  canvas of their own (`snipCanvasRef`, z-index 4) — not the overlay canvas, which carries the dark-mode invert filter. Pointer
  routing follows the cut tool (`snipDrag`). Ctrl+C copies the picture (the clipboard write starts inside the key press with a
  *promise*: `ClipboardItem({ 'image/png': promise })`), Ctrl+S saves, Esc leaves; "copy text" is `TextLayerManager.textInRect`.
  Copying a picture needs a secure context; on Android the fallback is the share sheet.
- **Ctrl+V** is Excalidraw's own paste handler (pictures, text, copied elements), which only runs when the focus is inside
  `.excalidraw` and its last pointer position (a `document` `pointermove`) was over its canvas. A window-capture `paste` listener in
  `ReaderCanvas` makes both true (focus, plus a synthetic `pointermove` at the last real pointer or the middle). Afterwards the
  select tool is switched on, and a pasted picture is resized once decoded: Excalidraw first gives it a 100 px square placeholder
  and its `status` stays `'pending'` for ever in an embed (don't wait for `'saved'`); the picture last copied from a region comes
  back at the region's size, any other is limited to 60 % of the page width.
- **EPUB** (`reader/EpubView.jsx` the engine wrapper, `pages/Reader/EpubReader.jsx` the screen, `reader/epubStyles.js` + `epubMarks.js` pure +
  unit-tested, `lib/epub.js`, `lib/bookFile.js`; `ReaderRoute` in `Reader.jsx` picks the screen by `doc.kind`). Reading is **foliate-js**
  (`<foliate-view>`, MIT, pinned to an exact version: its README says the API is unstable; epub.js was passed over — unmaintained, lodash/core-js).
  The row is the PDF's with `kind: 'epub'`, `page_count` = number of spine sections, `sizes: []`, `progress = { page: sectionIndex, offset: 0,
  pct, cfi }` (the server keeps `cfi` ≤ 2000 chars), `bookmarks = [{ id, u, cfi, label, fraction }]`; `docStore.js` accepts `kind` ∈ `pdf|epub`
  and page keys `s<index>`; `fileStore.contentType` serves a stored file as `application/pdf` / `application/epub+zip` by its first bytes.
  **Marks** are the PDF's marks with a CFI instead of rects: `{ id, u, type: hl|ul|st, color, cfi, text, note?, rects: [] }` per chapter
  (`s<index>`), merged/tombstoned/undone with the same `mergeMarks` / `markChanges` / `restoreMarks` and their own `History` in `EpubView`
  (`rects: []` so an older app draws nothing; the overlay holds one drawing per CFI, so marking the same words again *updates* the mark).
  `SelectionBar` and `MarkPopover` are reused. **There is no ink, no note pages, no Save PDF / Replace, no share link** for an EPUB (the Library
  card hides Share; the shared view is PDF-only — a share of an EPUB is the next step; `EpubView` already has `readOnly`).
  How it behaves — **scroll mode is one continuous scroll through the whole book** (`reader/EpubFlow` in `epubFlow.js` + pure `epubFlowMath.js`,
  unit-tested; foliate's own paginator shows only ONE chapter at a time, so scrolling stopped at each chapter end and "page separation" was
  invisible): `EpubFlow` is an `EventTarget` that looks like a `<foliate-view>` to `EpubView` (same `open/init/goTo/goToFraction/next/prev/
  search/addAnnotation/renderer.setStyles/getContents` and the same events) but owns a native scroller (`.epub-flow`, desk colour, scrollbar
  hidden) holding a column of **sheets** — one per chapter, `min(100%, 900px)` wide, paper colour, shadow, `GAP` 22 px of desk between them, like
  a PDF's pages. Each sheet is a pooled foliate view showing one chapter in `scrolled` flow with its frame set to the chapter's full height (so
  nothing scrolls inside it and the page scroller is the only one: touch inertia, wheel, keys and the scrollbar all just work). `POOL` (6) views
  are reused for the chapter being read, its neighbours and whatever else is within `REACH` (1.2) screens; the rest are let go (a chapter
  that was never loaded has no height: loaded ones are measured, `ResizeObserver` follows later growth — pictures, fonts). **Rules that were
  learnt the hard way:** (1) the text being read must not move when a sheet above it changes — `keepRef` measures the reference chapter's top
  before/after and sets an ABSOLUTE `scrollTop` (a relative `+=` after the browser has clamped the scroll to the shorter stack, when a tall
  chapter above is let go, lands at the top of the book: the wheel then "stalls" in a load/release loop); (2) a released view is *parked
  laid-out off-screen* (`PARKED`), never `display:none` — foliate does not reload a view that is asked for the chapter it already has, so a
  hidden one comes back with a zero layout and the sheet is a 121 px stub; (3) after a reflow (text size, window width, a growing chapter)
  `captureAnchor`/`restoreAnchor` put the text that was at the top of the screen back (the anchor is not replaced while a reflow is under way
  (`reflowing`), and is re-taken when the person moved meanwhile); (4) the last chapter gets desk after it (`tail`, `layoutTail`) so that a short
  last chapter chosen in the contents can reach the top of the screen; (5) `fraction` (the book's progress) is the share at the BOTTOM edge of
  the screen so the last screen reads 100 %. A hidden never-displayed `foliate-view` (the *model*) computes CFI, progress, contents item and
  search for the whole book from the synthetic `relocate` events `EpubFlow` feeds it. `EpubView`'s `engine` is `'flow'` (scroll), `'book'`
  (foliate paginated: pages, columns) or `'scroll'` (foliate scrolled, only for fixed-layout `pre-paginated` books — the wheel there turns the
  chapter after `WHEEL_PAST_END` px of overscroll); a change of reading style **rebuilds the engine at `lastCfi`** (book → scroll opens at the
  top of the page that was open: a page is a place by its start). Sheets carry `data-chapter` (what a test or a look at the page reads).
  The edges turn pages in book mode (`pageTurn`), a mouse click never hides the bars (a touch tap does). The look is `epubCss` through
  `renderer.setStyles` (re-applied by foliate on every chapter load): paper colours from `EPUB_PAPER` (`html` gets the paper's background so a
  short chapter and its sheet are one colour; the desk behind the sheets is `EPUB_DESK`, same values as `paper.js` DESK, set with `setLook`), `fontSize` % / `spacing` / `justify` from the settings (`epubFontSize`, `epubSpacing`,
  `epubJustify`; the paper is per document like a PDF's). The position is saved on every move (2.5 s debounce, **flushed on unmount** so a quick
  leave keeps it) and restored with `view.init({ lastLocation: cfi })`; `fraction` is the END of the visible text (a spread in book mode is
  longer than a screen in scroll mode: the same place reads as different percentages — compare by the words, not the %). A synced book that
  is not on the device is **downloaded whole** (`library.bookBlob`: foliate opens the zip in memory; `cacheOffline` when `autoCache`, else a
  plain `downloadBlob`). Search is `view.search` (an async generator: `{progress}` / `{label, subitems}` / `'done'`), Ctrl+F is caught inside the
  chapter frame too (`onFind`), `matchDiacritics` = the "accents must match" setting. Errors: `describeBookError` (`stage: download|open`) → the
  `reader.error.*` strings incl. `epub` (damaged / DRM); a damaged local copy of a synced book is dropped once and the server's read.
  Import: `importBook` sniffs the first bytes (`kindOfFile`: a ZIP is an EPUB — Android hands a copy *named* `.pdf` over whatever it is) and
  `importEpub` refuses what foliate cannot open or `assertReadable` finds unreadable (DRM) with `library.importError.epub`.
  **A book's chapters are web pages in `blob:` iframes that foliate marks `sandbox="allow-same-origin allow-scripts"`, and it does not strip
  scripts — so a book's script would run with the app's origin (IndexedDB, the session cookie) unless the page forbids it.** The build injects
  `<meta http-equiv="Content-Security-Policy" content="script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; object-src 'none';
  base-uri 'self'">` (`vite.config.js`, build only — Vite's dev server needs inline scripts); a `blob:` document inherits its creator's policy.
  Consequences: **no inline `<script>` in `index.html`** (the theme bootstrap is `public/theme-init.js`) and no `eval`/inline handlers in the app.
  Scenario `epub` proves a book's inline, external and event-handler scripts do not run. (Capacitor injects its bridge before the meta, so it is
  not affected — not run on a device.) Not done: share links for an EPUB, fixed-layout EPUBs (foliate has `fixed-layout.js`, untested here), RTL
  and vertical text (foliate supports them in its own views; `EpubFlow` stacks sheets top to bottom and sizes them by height, so a vertical-writing book would need
  its own look — not done), touch scrolling on a real device (headless Chrome only), footnote pop-ups, a text-size setting per book, searching the whole library.
- **"Open with" / share target** (`lib/openWith.js`, started from `main.jsx`): every platform hands a PDF over differently and
  ends as plain `File`s in `store/incomingStore.js`; `App.jsx` (`IncomingFiles`) brings a signed-in user to `/` and `Library`
  takes the files like "Add book" (the local/sync question, then the reader) — except that **one PDF you already have is just
  opened** (`findDuplicate`), with no question. Signed out, the files wait in the store. Per platform:
  *Android* `OpenWithPlugin.java` (VIEW + SEND/SEND_MULTIPLE filters in the manifest, for `application/pdf` and `application/epub+zip`, and
  the `.pdf` / `.epub` name patterns) copies the content:// stream into
  `cache/incoming/<uuid>.pdf` (`.epub` for an EPUB) off the main thread and fires `incoming`; JS calls `takePending()` (also once at start-up — the
  plugin is idempotent), reads the copy with `fetch(Capacitor.convertFileSrc(path))` and calls `discard()`.
  *Desktop* `main.rs`: Windows/Linux get the path as an argument (a second launch is forwarded by `tauri-plugin-single-instance`),
  macOS via `RunEvent::Opened`; each file is added to the fs plugin's **runtime scope** (`fs_scope().allow_file`) — the capability
  has `fs:allow-read-file` with no scope on purpose — and the page is told with `window.__quarcOpenFiles` + a `quarc-open-files`
  event (`eval`, held back until `on_page_load` Finished); the page reads it with `__TAURI__.fs.readFile`.
  *Installed PWA* `manifest.json` `file_handlers` → `launchQueue`, and `share_target` → `sw.js` keeps the POSTed file in the
  `quarc-reader-incoming` cache and redirects to `/?shared=1`. iOS can do none of this (no file handlers in a home-screen app).

## Gotchas found the hard way

- This folder is synced by **Proton Drive**: when a write races its sync it can leave `File (# Name clash <date> <id> #).ext`
  next to the real file and an edit can seem to vanish. After a batch of edits that "succeeded" but is not there, look for such a
  file, diff it against the real one, re-apply, delete it — and never `git add -A` with one present (it is not gitignored).
- **Never `window.confirm` (or `alert`).** The Windows app shows this page from the server, and Tauri's dialog plugin (there for
  Save-as) replaces `window.confirm` with an async function whose dialog the page is not allowed to open: a Promise is truthy, so
  `if (!window.confirm(…)) return` went on without asking. Ask with `askConfirm()` from `components/ConfirmDialog.jsx`.
- **A clicked text box would never wrap.** Excalidraw 0.18 gives a text box a fixed width (wrapping, `autoResize: false`) only
  when the text tool is dragged; a click starts one line growing right without end. `reader/textWrap.js` sizes a click's box
  from the page (`api.onPointerUp` runs just before Excalidraw's "wider than a few px?" check; the double-click path through
  `onChange` also switches the open editor to `pre-wrap`, which Excalidraw sets only once). The same file is in Quarc Notes.
- **No asset may be named `.mjs`.** pdf.js' worker is a module script, which browsers refuse unless the server calls it JavaScript,
  and the nginx image on the owner's server did not know `.mjs` (it sent a generic download): every PDF then failed with "Setting up
  fake worker failed: error loading dynamically imported module …/pdf.worker.min-<hash>.mjs" — shown as "could not be opened" /
  "could not be read as a PDF". Vite served it right, so no test saw it. `vite.config.js` (`assetFileNames`) now emits it as
  `pdf.worker.min-<hash>.js`, `nginx.conf` has a `location ~* \.mjs$ { default_type text/javascript; }` as well, `sw.js` caches under
  `quarc-reader-v2` (the old cache could hold the wrong-type response for good — `/assets/` is cache-first), and
  `describeOpenError` reports this as `engine`. Browser scenario `mime` serves `dist/` like such a server (`.mjs` → octet-stream).
- **A deploy must show up without a hard reload.** nginx used to send `index.html` with no `Cache-Control`, so a browser (and the
  desktop app's WebView) kept its copy for hours on a heuristic and went on loading the OLD content-hashed scripts — "the new
  feature only appears after Shift+F5". The service worker's page load also went through that HTTP cache. Now `nginx.conf` sends
  `Cache-Control: no-cache` for `/index.html` (every app route falls back to it), `/manifest.json` and `/sw.js`, and `sw.js` loads
  navigations with `fetch(request, { cache: 'no-cache' })` (a 304 when nothing changed). No nginx runs in the tests:
  `test/caching.test.js` checks the files for these rules. A device that already holds a stale `index.html` needs ONE hard reload
  after the first deploy that has the fix. Never add a blanket `expires`/`max-age` for the app — only `/assets/*` is hashed.
- Proton Drive can also rename a *build folder* mid-build: `frontend/dist/assets` became `assets (# Name clash … #)` and the
  test app then 404'd its main script (blank page, "no Username input"). Rebuild and check `ls frontend/dist/assets` before running the
  browser tests.
- Browser tests: the toasts stack at the bottom centre, *outside* the reader container, and swallow clicks there (a snip test
  clicked "on the page" and hit a toast). Click somewhere clear.

- Android "open with": `BridgeActivity.load()` already calls `onNewIntent(getIntent())`, so the plugin only needs
  `handleOnNewIntent` (not `load()`); ignore intents with `FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY` (recents re-delivers the old
  launch intent) and mark handled ones, or a killed-and-restored app imports the same PDF again. A `file://` URI is refused when
  it points into the app's own data dir. `pathPattern` in the manifest is written `.*\\.pdf` (aapt turns it into `.*\.pdf`).
- Desktop "open with": Windows' installer registers the app as a `.pdf` handler (`fileAssociations`, `rank: Alternate` is only
  honoured on macOS); `RunEvent::Opened` and `#[cfg(target_os = "macos")]` code can't be compiled on Windows — put the `cfg`
  on a block, never on an `if let` statement. The window loads a remote origin, so anything native it may call must be in
  `capabilities/default.json` (`remote.urls`).

- Excalidraw's UI (main menu, Library, help) is hidden with CSS in `ReaderCanvas`; `clearCanvas` is disabled (it would wipe
  every page). Keyboard keys typed while no input has focus go to the page — **Space = page down**.
- Pointer routing happens in the capture phase *before* Excalidraw. The "is this the drawing surface?" test must be
  "inside the reader and not on interactive UI", **not** "target is a canvas": in book mode the ink canvases are
  `clip-path`-ed to the current page, so margin touches land on other elements.
- Text selection moves focus: the note field in `SelectionBar` collapses the document selection, so the captured selection
  is kept while the bar's field has focus.
- React events bubble through portals to the React parent: a menu rendered in a portal inside a clickable card needs
  `stopPropagation` at the card's menu wrapper (Library `DocCard`).
- Excalidraw also renders an empty `[role=dialog]`; target this app's modals via `div[class*="z-[1100]"] [role=dialog]`.
- Book mode shows one page only: paper/marks are drawn for `bookPageRef` alone and Excalidraw's canvases are clipped.
- Dark mode is a CSS invert filter on the paper canvas (and the ink preview) — everything in `paper.js` is drawn in light colours.
- The reader re-applies its opening view every frame for 800 ms (Excalidraw restores its own state asynchronously). Every
  navigation path (`goToPage`, `scrollByScreen`, wheel, pointer) must call `stopInitialView()` or it is silently overridden.
- Test harness: `dumpDb` must never *create* the app's IndexedDB (a plain `open()` of a missing DB makes an empty v1 one that
  blocks the app's own upgrade) and must close its connection.
- Test harness: because every opening asks scroll/book and paper defaults to sepia, `lightMode(page)` injects
  `readMode: 'scroll'` / `paperMode: 'white'` (`testDefaults`, fills only missing keys); only scenario `style` uses the real
  defaults. Tests find library cards by `.cursor-pointer` / `div.group` with a `button[aria-label="More"]`, titles by
  `main p.line-clamp-2`, tabs by `nav button` — the "continue reading" hero is a `role=button` without those classes on purpose.
- A flex container that centres its child (`items-center`) cannot scroll to the child's overflowing top: use `m-auto` on the
  child (see `ReadingStyleDialog`). Floating panels (`useFloatingPosition`) stay below the tool dock (`DOCK_CLEAR`).
- pdf.js is the 4.10 **legacy** build (older Android WebViews); its cMaps/standard fonts are copied to `public/pdfjs/` by
  `scripts/copy-pdfjs-assets.mjs` (prebuild/predev) and are gitignored.

## Commands

```bash
cd backend  && npm test                  # 30 API tests (temp SQLite + data dir)
cd frontend && npm test                  # 244 unit tests (EPUB styles/marks/flow math/file kinds/open errors, geometry, ink, marks, export, find, snip, colour, open errors, keep-awake, undo history + ink diff, pdf links, pdf comments, start tool, scroll bar, caching rules, text wrap, paper textures, i18n, shapes; i18n lists run-time key families in DYNAMIC)
cd frontend && npm run build && cd ../tests && npm install && npm test   # browser tests (screenshots -> $E2E_OUT)
cd tests && node e2e.mjs reading         # one scenario: local cloud marks export share reading style openwith find mime errors awake dock snip pen tools undo links comments hand scrollbar barcolours epub epubcloud epubscroll texture library big   (529 checks in all)
cd frontend && npm run dev               # proxies /api/auth -> :3902 (quarc-auth), /api -> :3908
```

The browser tests use ports 39902/39908/44173 (not 3902/3908/4173) so they never collide with a developer's own
services. Don't patch JS test files with shell/Python string replacement — escapes get mangled; edit directly.

## Not done / next

- Share links for an EPUB (see its bullet); two-page spread in book mode for PDFs (the page-local storage already allows a
  different layout); password-protected PDFs; page thumbnails/outline panel; find-in-text extras (see its bullet above); opening a PDF
  *link* (http/https) from a browser in the app (the "open with" intent filters only cover content/file URIs).
- Builds: the Android debug APK builds on the dev machine with Android Studio's JDK and SDK (`JAVA_HOME` =
  `C:\Program Files\Android\Android Studio\jbr`, `ANDROID_HOME` = `%LOCALAPPDATA%\Android\Sdk`, then
  `mobile\android\gradlew.bat assembleDebug`); the desktop app builds with `cargo build` (a debug build can be pointed at
  the local test server with the `TAURI_CONFIG` env var plus a temporary capability for that origin, and driven through
  WebView2's `--remote-debugging-port`). Release APK signing, macOS and Linux are only ever built by the release workflow.
  The Android intent handling and the macOS "open" event were not run on a device/Mac; the rest of the open-with path
  (desktop binary, PWA, the web half of Android) was.
