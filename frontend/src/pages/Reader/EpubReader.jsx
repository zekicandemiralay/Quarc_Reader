import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, BookOpen, Scroll, Bookmark, BookmarkCheck, NotebookPen, MoreVertical, Cloud, HardDrive, Download, SlidersHorizontal, X, Quote, Search, List, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { collapse } from 'foliate-js/epubcfi.js';
import { db } from '../../lib/db';
import { on } from '../../lib/events';
import { describeBookError } from '../../lib/pdfError';
import useKeepAwake from '../../lib/useKeepAwake';
import { bookBlob, pdfSource, loadAnnotations, savePageAnnotations, updateDoc, saveProgress, markOpened, cacheOffline, removeOfflineCopy, setBookmarkDeleted } from '../../lib/library';
import { useSyncStatus } from '../../lib/sync';
import useAuthStore from '../../store/authStore';
import useSettings, { resolvePaper } from '../../store/settingsStore';
import { resolveTexture } from '../../reader/paperTexture';
import Popover, { MenuItem, MenuSeparator } from '../../components/Popover';
import { toast } from '../../components/Toasts';
import SyncModeDialog from '../../components/SyncModeDialog';
import ReadingStyleDialog from '../../components/ReadingStyleDialog';
import EpubView from '../../reader/EpubView';
import { allMarks, newBookmark, bookmarkIn } from '../../reader/epubMarks';
import { SPACINGS, clampFontSize, clampSpacing, stepFontSize } from '../../reader/epubStyles';
import { IconButton, Choice, TextureChoice, Centered, Spinner, OpenError } from './ui';

const PROGRESS_DELAY_MS = 2500;
const SLIDER_STEPS = 1000;

// An EPUB. What is shown, and the marks on it, is reader/EpubView.jsx; this is the screen around it — what is on top of the book
// (title bar, the way through it, contents / notes / search), what is done to the library row (position, bookmarks, sync) and how
// the book is fetched. It is the same app as the PDF reader (Reader.jsx): the same library row, the same sync, the same
// "scroll or book?" question — only the text reflows, so there are no pages, no ink and no note pages.
export default function EpubReader({ id }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const isDark = useSettings((s) => s.isDark);
  const paperMode = useSettings((s) => s.paperMode);
  const paperTexture = useSettings((s) => s.paperTexture);
  const readMode = useSettings((s) => s.readMode);
  const pageTurn = useSettings((s) => s.pageTurn);
  const fontSize = useSettings((s) => s.epubFontSize);
  const spacing = useSettings((s) => s.epubSpacing);
  const justify = useSettings((s) => s.epubJustify);
  const keepAwakeSetting = useSettings((s) => s.keepAwake);
  const updatePrefs = useSettings((s) => s.update);
  const syncState = useSyncStatus((s) => s.state);

  const doc = useLiveQuery(async () => (await db.docs.get(id)) ?? null, [id]);
  const [status, setStatus] = useState({ phase: 'loading' }); // loading | ready | error
  useKeepAwake(keepAwakeSetting && status.phase === 'ready');
  const [blob, setBlob] = useState(null);
  const [annotations, setAnnotations] = useState(null);
  const [startCfi, setStartCfi] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [book, setBook] = useState(null); // { toc } once the book is open
  const [loc, setLoc] = useState(null); // where the reader is: { fraction, cfi, index, tocItem }
  const [sessionMode, setSessionMode] = useState(null); // chosen for this opening of the book
  const [panel, setPanel] = useState(null); // 'toc' | 'notes' | 'search' | null
  const [menu, setMenu] = useState(null); // 'more' | 'view'
  const [dialog, setDialog] = useState(null); // 'sync'
  const [chrome, setChrome] = useState(true);
  const [marksVersion, setMarksVersion] = useState(0);
  const [slider, setSlider] = useState(null); // the value while the slider is being dragged
  const [search, setSearch] = useState({ query: '', state: 'idle', progress: 0, results: [] });
  const viewRef = useRef(null);
  const searchBox = useRef(null);
  const viewBtn = useRef(null);
  const menuBtn = useRef(null);
  const progressTimer = useRef(null);
  const pendingProgress = useRef(null);
  const searchRun = useRef(0);
  const sourceIsLocal = useRef(false);
  const retried = useRef(false);

  const mode = sessionMode ?? (readMode === 'ask' ? null : readMode);
  const paper = resolvePaper(doc?.settings?.paper || paperMode, isDark);
  const texture = resolveTexture(paperTexture, paper); // (none on dark paper)

  // ----- open the book --------------------------------------------------------------------------------------------

  const openKey = doc ? `${doc.id}:${doc.file_sha256}:${attempt}` : null;
  useEffect(() => {
    if (!doc) return undefined;
    let cancelled = false;
    setStatus({ phase: 'loading' });
    (async () => {
      let stage = 'download';
      let source = null;
      try {
        source = await pdfSource(doc);
        if (!source) {
          if (!cancelled) setStatus({ phase: 'error', code: doc.sync === 'cloud' ? (navigator.onLine ? 'not-ready' : 'offline') : 'missing' });
          return;
        }
        sourceIsLocal.current = !!source.local;
        const data = await bookBlob(doc, { keep: useSettings.getState().autoCache });
        if (!data) throw new Error('The file is not available.');
        stage = 'open';
        const rows = await loadAnnotations(doc.id);
        if (cancelled) return;
        setAnnotations(rows);
        setStartCfi(doc.progress?.cfi || null);
        setBlob(data);
        setStatus({ phase: 'ready' });
        markOpened(doc.id);
      } catch (err) {
        console.error('[Quarc Reader] could not open the book', { id: doc.id, from: source?.local ? 'this device' : 'the server', sha256: doc.file_sha256 }, err);
        if (!cancelled) setStatus({ phase: 'error', ...describeBookError(err, { stage, local: !!source?.local, online: navigator.onLine }) });
      }
    })();
    return () => {
      cancelled = true;
      setBlob(null);
      setAnnotations(null);
      setBook(null);
      setLoc(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  // A book that was "not on the server yet" opens by itself when the upload from the other device finishes.
  useEffect(() => {
    if (status.phase === 'error' && (status.code === 'not-ready' || status.code === 'gone') && doc?.file_ready) setAttempt((a) => a + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.file_ready]);

  // The book engine could not read it. A damaged copy kept on this device of a book that is also on the server is dropped once and
  // the server's is read instead.
  const onOpenError = useCallback(
    async (err) => {
      console.error('[Quarc Reader] the book could not be read', err);
      if (sourceIsLocal.current && doc?.sync === 'cloud' && doc.file_ready && !retried.current && (await removeOfflineCopy(doc.id))) {
        retried.current = true;
        setAttempt((a) => a + 1);
        return;
      }
      setStatus({ phase: 'error', ...describeBookError(err, { stage: 'open', local: sourceIsLocal.current, online: navigator.onLine }) });
    },
    [doc?.id, doc?.sync, doc?.file_ready]
  );

  useEffect(() => {
    if (doc?.title) document.title = `${doc.title} — Quarc Reader`;
    return () => {
      document.title = 'Quarc Reader';
    };
  }, [doc?.title]);

  // ----- position and marks ---------------------------------------------------------------------------------------

  const saveNow = useCallback(() => {
    clearTimeout(progressTimer.current);
    const p = pendingProgress.current;
    pendingProgress.current = null;
    if (p) saveProgress(id, p);
  }, [id]);
  useEffect(() => () => saveNow(), [saveNow]);

  const onRelocate = useCallback(
    (here) => {
      setLoc(here);
      pendingProgress.current = { page: here.index, offset: 0, pct: here.fraction, cfi: here.cfi };
      clearTimeout(progressTimer.current);
      progressTimer.current = setTimeout(saveNow, PROGRESS_DELAY_MS);
    },
    [saveNow]
  );
  const onSavePage = useCallback((pageKey, data) => savePageAnnotations(id, pageKey, data), [id]);

  // Another device changed chapters that are open here: merge them in.
  useEffect(
    () =>
      on('ann-changed', async ({ docId, pageKeys, remote }) => {
        if (!remote || docId !== id || !viewRef.current) return;
        const rows = await db.ann.bulkGet(pageKeys.map((k) => [id, k]));
        const map = new Map();
        for (const row of rows) {
          if (!row) continue;
          try {
            map.set(row.page_key, { ink: JSON.parse(row.ink_json), marks: JSON.parse(row.marks_json) });
          } catch {
            /* damaged row: ignore */
          }
        }
        if (map.size) viewRef.current.applyRemote(map);
      }),
    [id]
  );

  // ----- bookmarks -----------------------------------------------------------------------------------------------

  const bookmarks = useMemo(() => (doc?.bookmarks || []).filter((b) => !b.del && b.cfi), [doc?.bookmarks]);
  const hereBookmark = bookmarkIn(bookmarks, loc?.cfi);

  async function toggleBookmark() {
    if (!loc || !doc) return;
    const list = doc.bookmarks || [];
    const u = Date.now();
    const removing = hereBookmark;
    let added = null;
    if (!removing) {
      let point = loc.cfi;
      try {
        point = collapse(loc.cfi);
      } catch {
        /* keep the range: it still points at the right place */
      }
      added = newBookmark({ cfi: point, label: loc.tocItem?.label || '', fraction: loc.fraction });
    }
    await updateDoc(id, { bookmarks: removing ? list.map((b) => (b.id === removing.id ? { ...b, del: true, u } : b)) : [...list, added] });
    const bookmarkId = removing ? removing.id : added.id;
    viewRef.current?.recordOp({ undo: () => setBookmarkDeleted(id, bookmarkId, !removing), redo: () => setBookmarkDeleted(id, bookmarkId, !!removing) });
    toast(removing ? t('reader.bookmarkRemoved') : t('reader.bookmarkAdded'));
  }

  // ----- lists in the side panel ---------------------------------------------------------------------------------

  const marksList = useMemo(() => {
    const all = viewRef.current?.marks();
    return all ? allMarks(all) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marksVersion, panel]);

  async function runSearch(raw) {
    const query = raw.trim();
    const run = ++searchRun.current;
    const view = viewRef.current;
    if (!view) return;
    if (!query) {
      view.clearSearch();
      setSearch({ query: '', state: 'idle', progress: 0, results: [] });
      return;
    }
    setSearch({ query, state: 'running', progress: 0, results: [] });
    try {
      for await (const r of view.search({ query, matchCase: false, matchDiacritics: useSettings.getState().findAccents, matchWholeWords: false })) {
        if (run !== searchRun.current) return; // a newer search took over: this one is let go
        if (r === 'done') setSearch((s) => ({ ...s, state: 'done', progress: 1 }));
        else if (r.subitems) setSearch((s) => ({ ...s, results: [...s.results, r] }));
        else if (typeof r.progress === 'number') setSearch((s) => ({ ...s, progress: r.progress }));
      }
    } catch (err) {
      console.error('[Quarc Reader] search failed', err);
      if (run === searchRun.current) setSearch((s) => ({ ...s, state: 'done' }));
    }
  }

  function openPanel(name) {
    setMenu(null);
    setPanel((p) => (p === name ? null : name));
  }
  useEffect(() => {
    if (panel !== 'search') {
      // leaving the search takes its marks off the page
      if (search.state !== 'idle') {
        searchRun.current += 1;
        viewRef.current?.clearSearch();
        setSearch({ query: '', state: 'idle', progress: 0, results: [] });
      }
    } else searchBox.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel]);

  // Ctrl/Cmd+F finds in the book (EpubView passes it on, also from inside a chapter); Esc closes what is open.
  const openSearch = useCallback(() => {
    setMenu(null);
    setChrome(true);
    setPanel('search');
    requestAnimationFrame(() => searchBox.current?.focus());
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.target?.closest?.('[data-selection-bar], [data-overlay]')) {
        setMenu(null);
        setPanel(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // ----- the way through the book ---------------------------------------------------------------------------------

  const fraction = loc?.fraction ?? doc?.progress?.pct ?? 0;
  const commitSlider = () => {
    if (slider === null) return;
    viewRef.current?.goToFraction(slider / SLIDER_STEPS);
    setSlider(null);
  };

  function setDocSetting(patch) {
    updateDoc(id, { settings: { ...(doc.settings || {}), ...patch } });
  }

  // ----- the screen ----------------------------------------------------------------------------------------------

  if (doc === null) {
    return (
      <Centered>
        <p className="font-serif text-xl text-neutral-600 dark:text-neutral-300">{t('reader.notFound')}</p>
        <button type="button" onClick={() => navigate('/')} className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-white shadow-soft hover:bg-accent-dark">
          {t('reader.backToLibrary')}
        </button>
      </Centered>
    );
  }
  if (!doc || (user && doc.owner && doc.owner !== user.id)) return <Centered>{doc ? <p>{t('reader.notYours')}</p> : <Spinner />}</Centered>;
  if (status.phase === 'error') return <OpenError status={status} />;

  const ready = status.phase === 'ready' && blob && annotations;
  const asking = mode === null;
  const showBars = chrome && ready && !asking;
  const sliderValue = slider ?? Math.round(Math.min(1, Math.max(0, fraction)) * SLIDER_STEPS);
  const percent = Math.round((slider !== null ? slider / SLIDER_STEPS : fraction) * 100);
  const textStyle = { fontSize: clampFontSize(fontSize), spacing: clampSpacing(spacing), justify };

  return (
    <div data-testid="epub-reader" className="relative h-full overflow-hidden bg-neutral-100 dark:bg-neutral-950">
      {ready && !asking && (
        <EpubView
          key={`${doc.id}:${attempt}`}
          ref={viewRef}
          blob={blob}
          mode={mode}
          paper={paper}
          texture={texture}
          textStyle={textStyle}
          pageTurn={pageTurn}
          initialCfi={startCfi}
          marks={annotations}
          onSavePage={onSavePage}
          onRelocate={onRelocate}
          onReady={(info) => setBook({ toc: info.toc || [] })}
          onError={onOpenError}
          onMarksChange={() => setMarksVersion((v) => v + 1)}
          onTap={() => setChrome((c) => !c)}
          onFind={openSearch}
        />
      )}
      {!ready && !asking && (
        <Centered>
          <Spinner />
          <p className="text-sm text-neutral-500">{t('reader.opening')}</p>
        </Centered>
      )}

      {asking && (
        <ReadingStyleDialog
          doc={doc}
          onBack={() => navigate('/')}
          onChoose={(choice, remember) => {
            setSessionMode(choice);
            if (remember) updatePrefs({ readMode: choice });
          }}
        />
      )}

      {showBars && (
        <header data-testid="epub-header" className="glass absolute inset-x-0 top-0 z-10 flex items-center gap-0.5 border-b border-neutral-200/70 px-2 py-1.5 dark:border-neutral-800">
          <IconButton title={t('reader.backToLibrary')} onClick={() => navigate('/')}>
            <ArrowLeft size={20} />
          </IconButton>
          <div className="min-w-0 flex-1 px-2">
            <h1 className="truncate font-serif text-[15px] font-semibold leading-tight">{doc.title}</h1>
            <p className="flex items-center gap-1.5 truncate text-xs text-neutral-500">
              {doc.sync === 'cloud' ? <Cloud size={12} className="shrink-0" /> : <HardDrive size={12} className="shrink-0" />}
              <span className="truncate">
                {doc.sync === 'cloud' ? (syncState === 'offline' ? t('sync.offline') : doc.file_ready ? t('sync.synced') : t('sync.uploading')) : t('sync.localOnly')}
                {doc.author ? ` · ${doc.author}` : ''}
              </span>
            </p>
          </div>
          <IconButton title={t('epub.contents')} onClick={() => openPanel('toc')} active={panel === 'toc'} data-testid="epub-contents-btn">
            <List size={20} />
          </IconButton>
          <IconButton title={t('find.title')} onClick={() => openPanel('search')} active={panel === 'search'} data-testid="epub-search-btn">
            <Search size={20} />
          </IconButton>
          <IconButton title={hereBookmark ? t('reader.removeBookmark') : t('epub.addBookmark')} onClick={toggleBookmark} active={!!hereBookmark} data-testid="epub-bookmark-btn">
            {hereBookmark ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
          </IconButton>
          <IconButton title={t('reader.notesAndHighlights')} onClick={() => openPanel('notes')} active={panel === 'notes'} data-testid="epub-notes-btn">
            <NotebookPen size={20} />
          </IconButton>
          <span ref={viewBtn}>
            <IconButton title={t('reader.view')} onClick={() => setMenu(menu === 'view' ? null : 'view')} active={menu === 'view'} data-testid="epub-view-btn">
              {mode === 'book' ? <BookOpen size={20} /> : <Scroll size={20} />}
            </IconButton>
          </span>
          <span ref={menuBtn}>
            <IconButton title={t('common.more')} onClick={() => setMenu(menu === 'more' ? null : 'more')} active={menu === 'more'}>
              <MoreVertical size={20} />
            </IconButton>
          </span>
          <div className="pointer-events-none absolute inset-x-0 -bottom-px h-[3px] bg-transparent">
            <div data-testid="read-progress" className="h-full rounded-r-full bg-accent transition-[width] duration-500" style={{ width: `${Math.round(Math.min(1, fraction) * 100)}%` }} />
          </div>
        </header>
      )}

      {showBars && (
        <footer data-testid="epub-footer" className="glass absolute inset-x-0 bottom-0 z-10 border-t border-neutral-200/70 px-2 py-1.5 dark:border-neutral-800">
          <div className="mx-auto flex max-w-2xl items-center gap-1">
            <IconButton title={t('epub.prevPage')} onClick={() => viewRef.current?.prev()} data-testid="epub-prev">
              <ChevronLeft size={20} />
            </IconButton>
            <div className="min-w-0 flex-1">
              <input
                type="range"
                data-testid="epub-slider"
                aria-label={t('epub.progress')}
                min={0}
                max={SLIDER_STEPS}
                value={sliderValue}
                onChange={(e) => setSlider(Number(e.target.value))}
                onPointerUp={commitSlider}
                onKeyUp={commitSlider}
                onBlur={commitSlider}
                className="block h-4 w-full cursor-pointer accent-violet-600"
              />
              <div className="flex items-baseline justify-between gap-3 text-xs text-neutral-500">
                <span data-testid="epub-chapter" className="min-w-0 truncate">{loc?.tocItem?.label || ''}</span>
                <span data-testid="epub-position" className="shrink-0 tabular-nums">{percent}%</span>
              </div>
            </div>
            <IconButton title={t('epub.nextPage')} onClick={() => viewRef.current?.next()} data-testid="epub-next">
              <ChevronRight size={20} />
            </IconButton>
          </div>
        </footer>
      )}

      {panel && ready && !asking && (
        <aside data-testid={`epub-panel-${panel}`} className="absolute bottom-0 right-0 top-[54px] z-20 flex w-full max-w-sm flex-col rounded-tl-3xl border-l border-neutral-200/70 bg-surface shadow-float dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between px-5 pb-2 pt-4">
            <h2 className="font-serif text-xl font-semibold">{panel === 'toc' ? t('epub.contents') : panel === 'search' ? t('find.title') : t('reader.notesAndHighlights')}</h2>
            <IconButton title={t('common.close')} onClick={() => setPanel(null)}>
              <X size={18} />
            </IconButton>
          </div>

          {panel === 'toc' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              {(book?.toc || []).length === 0 ? <p className="px-3 py-2 text-sm text-neutral-400">{t('epub.noContents')}</p> : <TocList items={book.toc} current={loc?.tocItem?.href} onGo={(href) => { viewRef.current?.goTo(href); if (window.innerWidth < 640) setPanel(null); }} />}
            </div>
          )}

          {panel === 'search' && (
            <div className="flex min-h-0 flex-1 flex-col px-3 pb-4">
              <form
                className="mb-2 flex gap-2 px-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(searchBox.current?.value || '');
                }}
              >
                <input
                  ref={searchBox}
                  data-testid="epub-search-input"
                  type="search"
                  defaultValue={search.query}
                  placeholder={t('epub.searchPlaceholder')}
                  className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-neutral-600"
                />
                <button type="submit" className="rounded-xl bg-accent px-3 text-sm font-medium text-white hover:bg-accent-dark" aria-label={t('find.title')}>
                  <Search size={16} />
                </button>
              </form>
              {search.state === 'running' && (
                <div className="mx-2 mb-2">
                  <div className="h-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
                    <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(search.progress * 100)}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-neutral-400">{t('epub.searching', { pct: Math.round(search.progress * 100) })}</p>
                </div>
              )}
              {search.state === 'done' && (
                <p data-testid="epub-search-count" className="mx-2 mb-2 text-xs text-neutral-400">
                  {search.results.length ? t('epub.found', { count: search.results.reduce((n, r) => n + r.subitems.length, 0) }) : t('epub.noResults')}
                </p>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto">
                {search.results.map((group, gi) => (
                  <div key={gi} className="mb-2">
                    <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{group.label || ' '}</p>
                    {group.subitems.map((hit, hi) => (
                      <button
                        key={hi}
                        data-testid="epub-search-result"
                        className="mb-1 block w-full rounded-2xl px-3 py-2 text-left text-sm leading-snug hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        onClick={() => {
                          viewRef.current?.goTo(hit.cfi);
                          if (window.innerWidth < 640) setPanel(null);
                        }}
                      >
                        <span className="text-neutral-500">{hit.excerpt?.pre}</span>
                        <mark className="rounded bg-yellow-200 px-0.5 text-neutral-900">{hit.excerpt?.match}</mark>
                        <span className="text-neutral-500">{hit.excerpt?.post}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {panel === 'notes' && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
              {bookmarks.length > 0 && (
                <section className="mb-4">
                  <h3 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('reader.bookmarks')}</h3>
                  {bookmarks.map((b) => (
                    <div key={b.id} className="group flex items-center gap-1 rounded-2xl hover:bg-neutral-100 dark:hover:bg-neutral-800">
                      <button
                        data-testid="epub-bookmark-item"
                        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left"
                        onClick={() => {
                          viewRef.current?.goTo(b.cfi);
                          if (window.innerWidth < 640) setPanel(null);
                        }}
                      >
                        <Bookmark size={16} className="shrink-0 fill-accent/20 text-accent" />
                        <span className="min-w-0 flex-1 truncate text-sm">{b.label || `${Math.round((b.fraction || 0) * 100)}%`}</span>
                        <span className="shrink-0 text-xs tabular-nums text-neutral-400">{Math.round((b.fraction || 0) * 100)}%</span>
                      </button>
                    </div>
                  ))}
                </section>
              )}
              <section>
                <h3 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('reader.highlights')}</h3>
                {marksList.length === 0 && (
                  <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-neutral-400">
                    <Quote size={28} />
                    <p className="text-sm">{t('epub.noHighlights')}</p>
                  </div>
                )}
                {marksList.map(({ key, mark }) => (
                  <div key={mark.id} data-testid="epub-mark-item" className="group mb-1.5 rounded-2xl border-l-4 bg-neutral-50 px-3 py-2.5 hover:bg-neutral-100 dark:bg-neutral-800/60 dark:hover:bg-neutral-800" style={{ borderLeftColor: mark.color }}>
                    <button
                      className="flex w-full items-start text-left"
                      onClick={() => {
                        viewRef.current?.showMark(mark);
                        if (window.innerWidth < 640) setPanel(null);
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-3 font-serif text-[15px] leading-snug">{mark.text}</span>
                        {mark.note && <span className="mt-1.5 block rounded-xl bg-accent-soft px-2.5 py-1.5 text-xs text-accent-dark dark:bg-accent/20 dark:text-accent-ring">{mark.note}</span>}
                      </span>
                    </button>
                    <button title={t('common.delete')} className="mt-1 hidden text-xs text-red-500 group-hover:inline" onClick={() => viewRef.current?.removeMark(key, mark.id)}>
                      {t('common.delete')}
                    </button>
                  </div>
                ))}
              </section>
            </div>
          )}
        </aside>
      )}

      <Popover anchorRef={viewBtn} open={menu === 'view'} onClose={() => setMenu(null)} align="end" className="w-72 p-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('reader.readingMode')}</div>
        <Choice
          options={[
            ['scroll', t('reader.modeScroll'), Scroll],
            ['book', t('reader.modeBook'), BookOpen],
          ]}
          value={mode}
          onChange={(v) => setSessionMode(v)}
        />
        <p className="mt-1.5 text-xs text-neutral-400">{t('reader.modeHint')}</p>

        <div className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('reader.paper')}</div>
        <Choice
          options={[
            ['sepia', t('reader.paperSepia')],
            ['white', t('reader.paperWhite')],
            ['dark', t('reader.paperDark')],
            ['auto', t('reader.paperAuto')],
          ]}
          value={doc.settings?.paper || paperMode}
          onChange={(v) => setDocSetting({ paper: v })}
          cols={2}
        />
        <p className="mt-1.5 text-xs text-neutral-400">{t('reader.paperHint')}</p>

        {paper !== 'dark' && (
          <>
            <div className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('reader.texture')}</div>
            <TextureChoice value={texture} paper={paper} onChange={(v) => updatePrefs({ paperTexture: v })} />
          </>
        )}

        <div className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('epub.textSize')}</div>
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-neutral-100 p-1 dark:bg-neutral-900/60">
          <button type="button" title={t('epub.smaller')} aria-label={t('epub.smaller')} data-testid="epub-font-smaller" className="flex h-9 w-12 items-center justify-center rounded-xl hover:bg-surface dark:hover:bg-neutral-700" onClick={() => updatePrefs({ epubFontSize: stepFontSize(fontSize, -1) })}>
            <Minus size={16} />
          </button>
          <span data-testid="epub-font-size" className="text-sm tabular-nums">{clampFontSize(fontSize)}%</span>
          <button type="button" title={t('epub.larger')} aria-label={t('epub.larger')} data-testid="epub-font-larger" className="flex h-9 w-12 items-center justify-center rounded-xl hover:bg-surface dark:hover:bg-neutral-700" onClick={() => updatePrefs({ epubFontSize: stepFontSize(fontSize, 1) })}>
            <Plus size={16} />
          </button>
        </div>

        <div className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('epub.spacing')}</div>
        <Choice options={SPACINGS.map((v) => [String(v), String(v)])} value={String(clampSpacing(spacing))} onChange={(v) => updatePrefs({ epubSpacing: Number(v) })} />

        <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm">
          <input type="checkbox" data-testid="epub-justify" checked={!!justify} onChange={(e) => updatePrefs({ epubJustify: e.target.checked })} className="h-4 w-4 rounded accent-violet-600" />
          {t('epub.justify')}
        </label>

        {mode === 'book' && (
          <>
            <div className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-widest text-neutral-400">{t('reader.pageTurn')}</div>
            <Choice
              options={[
                ['swipe', t('reader.turnSwipe')],
                ['tap', t('reader.turnTap')],
                ['both', t('reader.turnBoth')],
              ]}
              value={pageTurn}
              onChange={(v) => updatePrefs({ pageTurn: v })}
              cols={3}
            />
          </>
        )}
      </Popover>

      <Popover anchorRef={menuBtn} open={menu === 'more'} onClose={() => setMenu(null)} align="end" className="w-64">
        <MenuItem
          icon={doc.sync === 'cloud' ? HardDrive : Cloud}
          onClick={() => {
            setMenu(null);
            setDialog('sync');
          }}
        >
          {doc.sync === 'cloud' ? t('library.stopSync') : t('library.startSync')}
        </MenuItem>
        {doc.sync === 'cloud' && (
          <MenuItem
            icon={Download}
            onClick={() => {
              setMenu(null);
              cacheOffline(doc.id).then(() => toast(t('library.downloaded'))).catch(() => toast(t('library.downloadFailed')));
            }}
          >
            {t('library.downloadOffline')}
          </MenuItem>
        )}
        <MenuSeparator />
        <MenuItem icon={SlidersHorizontal} onClick={() => setMenu('view')}>
          {t('reader.view')}
        </MenuItem>
      </Popover>

      {dialog === 'sync' && <SyncModeDialog doc={doc} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />}
    </div>
  );
}

function TocList({ items, current, onGo, depth = 0 }) {
  return items.map((item, i) => (
    <div key={`${item.href}:${i}`}>
      <button
        type="button"
        data-testid="epub-toc-item"
        onClick={() => onGo(item.href)}
        style={{ paddingLeft: 12 + depth * 16 }}
        className={`block w-full rounded-xl py-2 pr-3 text-left text-sm leading-snug hover:bg-neutral-100 dark:hover:bg-neutral-800 ${item.href === current ? 'bg-accent-soft font-medium text-accent-dark dark:bg-accent/20 dark:text-accent-ring' : ''}`}
      >
        {item.label}
      </button>
      {item.subitems?.length > 0 && <TocList items={item.subitems} current={current} onGo={onGo} depth={depth + 1} />}
    </div>
  ));
}
