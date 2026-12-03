import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Underline, Strikethrough, Highlighter, Trash2, Copy, X, StickyNote } from 'lucide-react';
import { MARK_COLORS, markBounds } from './marks';
import { useFloatingPosition } from './SelectionBar';

// What you get when you tap an existing highlight or sticky note: change its colour (a highlight: or style), read/edit its note,
// copy the highlighted text, or delete it. `draft`: a sticky note that is not stored yet (it is, once something is typed).
export default function MarkPopover({ mark, anchor, container, readOnly, draft = false, onChange, onDelete, onClose }) {
  const { t, i18n } = useTranslation();
  const sticky = mark.type === 'nt';
  const [note, setNote] = useState(mark.note || '');
  useEffect(() => setNote(mark.note || ''), [mark.id, mark.note]);

  // (a sticky note's popover is taller: a header, and more lines to write in — it must not cover the note's own icon)
  const height = readOnly ? 120 : sticky ? 215 : 170;
  const pos = useFloatingPosition(container, { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }, { width: 300, height, gap: sticky ? 24 : 10 });

  // The popover can go away without the text box losing focus first (a tap elsewhere on the page closes it): what was typed is
  // committed then too.
  const typed = useRef({});
  typed.current = { note, saved: mark.note || '', onChange };
  const commitNote = () => {
    const { note: now, saved, onChange: change } = typed.current;
    if (saved !== now.trim()) {
      typed.current.saved = now.trim();
      change({ note: now.trim() || undefined });
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => !readOnly && commitNote(), [mark.id]);

  const meta = sticky && (mark.author || mark.date) ? [mark.author, mark.date ? new Date(mark.date).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) : ''].filter(Boolean).join(' · ') : '';

  return (
    <div
      data-overlay
      data-testid="mark-popover"
      className="absolute z-[6] flex w-[300px] flex-col gap-2 rounded-2xl border border-neutral-200/80 bg-surface/95 p-3 shadow-float backdrop-blur-xl dark:border-neutral-700 dark:bg-neutral-800/95"
      style={{ left: pos.left, top: pos.top }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {sticky && (
        <div className="flex items-center gap-2 px-1">
          <StickyNote size={15} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-xs text-neutral-500">{meta || t('comments.note')}</span>
          {readOnly && (
            <button type="button" title={t('common.close')} className="rounded-xl p-1 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={onClose}>
              <X size={15} />
            </button>
          )}
        </div>
      )}
      {mark.text && <p className="line-clamp-3 px-1 font-serif text-[13px] italic leading-snug text-neutral-500 dark:text-neutral-400">“{mark.text}”</p>}
      {readOnly ? (
        mark.note && <p className="max-h-48 overflow-y-auto whitespace-pre-wrap px-1 text-sm">{mark.note}</p>
      ) : (
        <>
          <div className="flex items-center gap-1">
            {MARK_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onChange({ color: c })}
                className={`h-6 w-6 rounded-full ring-2 ring-offset-1 ring-offset-white dark:ring-offset-neutral-800 ${mark.color === c ? 'ring-accent' : 'ring-transparent'}`}
                style={{ backgroundColor: c }}
                aria-label={c}
              />
            ))}
            {!sticky && <div className="mx-1 h-5 w-px bg-neutral-300 dark:bg-neutral-600" />}
            {!sticky &&
              [
                ['hl', Highlighter],
                ['ul', Underline],
                ['st', Strikethrough],
              ].map(([type, Icon]) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => onChange({ type })}
                  className={`rounded-xl p-1.5 ${mark.type === type ? 'bg-accent text-white' : 'hover:bg-neutral-100 dark:hover:bg-neutral-700'}`}
                >
                  <Icon size={15} />
                </button>
              ))}
            <div className="flex-1" />
            <button type="button" title={t('common.close')} className="rounded-xl p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={commitNote}
            autoFocus={draft}
            placeholder={t('reader.notePlaceholder')}
            rows={sticky ? 3 : 2}
            className="resize-none rounded-xl border border-neutral-300 bg-transparent p-2.5 text-sm outline-none focus:border-accent dark:border-neutral-600"
          />
          <div className="flex items-center justify-between">
            {sticky ? (
              <span className="px-2 text-xs text-neutral-400">{draft ? t('comments.typeToKeep') : ''}</span>
            ) : (
              <button
                type="button"
                className="flex items-center gap-1 rounded-xl px-2 py-1 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-700"
                onClick={() => navigator.clipboard?.writeText(mark.text || '').catch(() => {})}
              >
                <Copy size={14} /> {t('common.copy')}
              </button>
            )}
            <button
              type="button"
              className="flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
              onClick={() => {
                if (!draft) commitNote();
                else typed.current.saved = typed.current.note.trim(); // a draft that is thrown away is not stored on the way out
                onDelete();
              }}
            >
              <Trash2 size={14} /> {t('common.delete')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export { markBounds };
