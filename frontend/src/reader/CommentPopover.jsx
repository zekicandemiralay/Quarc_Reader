import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Check, RotateCcw, Pencil, Trash2, Send, MessageSquare } from 'lucide-react';
import { useFloatingPosition } from './SelectionBar';

// A comment that is in the PDF itself (pdfComments.js): who wrote what and when, the replies, and — unless this is a read-only
// view — answering it, marking it resolved, correcting its words or deleting it. The file in the library is not changed; "Save PDF"
// writes all of it into the copy.
export default function CommentPopover({ comment, anchor, container, readOnly, actionable = true, onReply, onDeleteReply, onStatus, onEdit, onDelete, onClose }) {
  const { t, i18n } = useTranslation();
  const [reply, setReply] = useState('');
  const [editing, setEditing] = useState(null); // the new words while the comment is being edited
  const pos = useFloatingPosition(container, { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }, { width: 320, height: readOnly ? 200 : 320 });
  const canAct = !readOnly && actionable;
  const when = (date) => (date ? new Date(date).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const who = (author, date) => [author || t('comments.someone'), when(date)].filter(Boolean).join(' · ');

  function send() {
    const text = reply.trim();
    if (!text) return;
    onReply(text);
    setReply('');
  }

  return (
    <div
      data-overlay
      data-testid="comment-popover"
      role="dialog"
      aria-label={t('comments.comment')}
      className="absolute z-[6] flex max-h-[70vh] w-[320px] flex-col gap-2 rounded-2xl border border-neutral-200/80 bg-surface/95 p-3 shadow-float backdrop-blur-xl dark:border-neutral-700 dark:bg-neutral-800/95"
      style={{ left: pos.left, top: pos.top }}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="flex items-start gap-2 px-1">
        <MessageSquare size={15} className="mt-0.5 shrink-0 text-blue-600" />
        <div className="min-w-0 flex-1">
          <p data-testid="comment-meta" className="truncate text-xs text-neutral-500">
            {who(comment.author, comment.date)}
          </p>
          {(comment.status || comment.edited) && (
            <p className="mt-0.5 flex gap-1.5 text-[11px]">
              {comment.status && (
                <span data-testid="comment-status" className="rounded-full bg-neutral-200/80 px-2 py-0.5 font-medium text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">
                  {t(`comments.status.${comment.status}`)}
                </span>
              )}
              {comment.edited && <span className="py-0.5 text-neutral-400">{t('comments.edited')}</span>}
            </p>
          )}
        </div>
        <button type="button" title={t('common.close')} className="rounded-xl p-1 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="min-h-0 overflow-y-auto">
        {editing === null ? (
          <p data-testid="comment-text" className="select-text whitespace-pre-wrap break-words px-1 text-sm">
            {comment.text || <span className="italic text-neutral-400">{t('comments.noText')}</span>}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <textarea
              data-testid="comment-edit-box"
              autoFocus
              value={editing}
              onChange={(e) => setEditing(e.target.value)}
              rows={3}
              className="resize-none rounded-xl border border-neutral-300 bg-transparent p-2.5 text-sm outline-none focus:border-accent dark:border-neutral-600"
            />
            <div className="flex justify-end gap-1.5 text-sm">
              <button type="button" className="rounded-xl px-2.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="rounded-xl bg-accent px-2.5 py-1 font-medium text-white"
                onClick={() => {
                  if (editing.trim() !== (comment.text || '')) onEdit(editing.trim());
                  setEditing(null);
                }}
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        )}

        {comment.replies.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1.5 border-t border-neutral-200/70 pt-2 dark:border-neutral-700">
            {comment.replies.map((r) => (
              <li key={r.id || r.ref} data-testid="comment-reply" className="group flex items-start gap-1 rounded-xl bg-neutral-100/80 px-2.5 py-1.5 dark:bg-neutral-700/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] text-neutral-500">{who(r.author, r.date)}</span>
                  <span className="block select-text whitespace-pre-wrap break-words text-sm">{r.text}</span>
                </span>
                {canAct && r.own && (
                  <button type="button" title={t('comments.deleteReply')} className="rounded-lg p-1 text-neutral-400 hover:text-red-500" onClick={() => onDeleteReply(r.id)}>
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {canAct && (
        <>
          <div className="flex items-end gap-1.5">
            <textarea
              data-testid="comment-reply-box"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
              }}
              placeholder={t('comments.replyPlaceholder')}
              rows={1}
              className="min-w-0 flex-1 resize-none rounded-xl border border-neutral-300 bg-transparent px-2.5 py-2 text-sm outline-none focus:border-accent dark:border-neutral-600"
            />
            <button type="button" title={t('comments.send')} data-testid="comment-send" disabled={!reply.trim()} className="rounded-xl bg-accent p-2.5 text-white disabled:opacity-40" onClick={send}>
              <Send size={14} />
            </button>
          </div>
          <div className="flex items-center gap-1 text-sm">
            {comment.status ? (
              <button type="button" data-testid="comment-reopen" className="flex items-center gap-1 rounded-xl px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={() => onStatus('None')}>
                <RotateCcw size={14} /> {t('comments.reopen')}
              </button>
            ) : (
              <button type="button" data-testid="comment-resolve" className="flex items-center gap-1 rounded-xl px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={() => onStatus('Completed')}>
                <Check size={14} /> {t('comments.resolve')}
              </button>
            )}
            <button type="button" data-testid="comment-edit" className="flex items-center gap-1 rounded-xl px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-700" onClick={() => setEditing(comment.text || '')}>
              <Pencil size={14} /> {t('comments.edit')}
            </button>
            <div className="flex-1" />
            <button type="button" data-testid="comment-delete" className="flex items-center gap-1 rounded-xl px-2 py-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40" onClick={onDelete}>
              <Trash2 size={14} /> {t('common.delete')}
            </button>
          </div>
        </>
      )}
      {!readOnly && !actionable && <p className="px-1 text-xs text-neutral-400">{t('comments.readOnlyOne')}</p>}
    </div>
  );
}
