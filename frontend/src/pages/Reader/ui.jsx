import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CloudOff } from 'lucide-react';
import useAuthStore from '../../store/authStore';
import { TEXTURES, textureUrl, edgeShadow } from '../../reader/paperTexture';
import { PAPER } from '../../reader/paper';

// Small pieces both readers (the PDF's and the EPUB's) are built from.

// Errors where trying again can help (the server may be back, the upload may have finished).
const RETRYABLE = ['offline', 'not-ready', 'network', 'server', 'gone', 'engine', 'unknown'];

export function IconButton({ children, title, onClick, active, ...rest }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
        active ? 'bg-accent-soft text-accent-dark dark:bg-accent/25 dark:text-accent-ring' : 'text-neutral-600 hover:bg-neutral-200/60 dark:text-neutral-300 dark:hover:bg-neutral-700/60'
      }`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function PrimaryButton({ children, onClick }) {
  return (
    <button type="button" onClick={onClick} className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-white shadow-soft hover:bg-accent-dark">
      {children}
    </button>
  );
}

export function Choice({ options, value, onChange, cols }) {
  const n = cols || options.length;
  return (
    <div className="grid gap-1.5 rounded-2xl bg-neutral-100 p-1 dark:bg-neutral-900/60" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {options.map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-sm transition ${
            value === key ? 'bg-surface font-medium text-accent-dark shadow-soft dark:bg-neutral-700 dark:text-accent-ring' : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-300'
          }`}
        >
          {Icon && <Icon size={15} />}
          {label}
        </button>
      ))}
    </div>
  );
}

// The paper textures, each shown on the colour of the paper it would lie on ('sepia' | 'white').
export function TextureChoice({ value, paper, onChange }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {TEXTURES.map((id) => (
        <button key={id} type="button" data-testid={`texture-${id}`} aria-pressed={value === id} onClick={() => onChange(id)} className="flex min-w-0 flex-col items-center gap-1">
          <span
            className={`block h-11 w-full rounded-lg border ${value === id ? 'border-accent ring-2 ring-accent/50' : 'border-neutral-300 dark:border-neutral-600'}`}
            style={{ backgroundColor: PAPER[paper] || PAPER.white, backgroundImage: textureUrl(id), backgroundSize: '160px 160px', boxShadow: edgeShadow(id) === 'none' ? undefined : edgeShadow(id).replace(/\d+px(?= rgba)/, '12px') }}
          />
          <span className={`w-full truncate text-center text-[11px] ${value === id ? 'font-medium text-accent-dark dark:text-accent-ring' : 'text-neutral-500'}`}>{t(`reader.textureName.${id}`)}</span>
        </button>
      ))}
    </div>
  );
}

export function Centered({ children }) {
  return <div className="flex h-full flex-col items-center justify-center gap-4 p-6">{children}</div>;
}

export function Spinner() {
  return <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-neutral-200 border-t-accent dark:border-neutral-700" />;
}

// Why a document would not open: what the person can do about it, and the technical detail (also in the console).
// `status`: { code, detail? } as lib/pdfError.js describes them.
export function OpenError({ status }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Centered>
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-neutral-100 text-neutral-400 dark:bg-neutral-800">
        <CloudOff size={36} />
      </div>
      <p data-testid="reader-error" className="max-w-sm text-center font-serif text-lg text-neutral-700 dark:text-neutral-200">{t(`reader.error.${status.code}`)}</p>
      {status.detail && (
        <p data-testid="reader-error-detail" className="max-w-sm select-text break-words text-center text-xs text-neutral-400">
          {t('reader.errorDetails')}: {status.detail}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <PrimaryButton onClick={() => navigate('/')}>{t('reader.backToLibrary')}</PrimaryButton>
        {RETRYABLE.includes(status.code) && (
          <button className="rounded-full border border-neutral-300 px-5 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800" onClick={() => window.location.reload()}>
            {t('common.retry')}
          </button>
        )}
        {status.code === 'signin' && (
          <button
            data-testid="reader-signin"
            className="rounded-full border border-neutral-300 px-5 py-2 text-sm hover:bg-neutral-100 dark:border-neutral-600 dark:hover:bg-neutral-800"
            onClick={async () => {
              await useAuthStore.getState().logout();
              navigate('/login');
            }}
          >
            {t('reader.error.signInAgain')}
          </button>
        )}
      </div>
    </Centered>
  );
}
