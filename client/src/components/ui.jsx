import { useEffect, useRef, useState } from 'react';
import { X, Loader2, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { initials } from '../lib/format';
import { useToasts } from '../store/ui';

export const STATUS = {
  online: { label: 'Active', color: 'bg-ok' },
  away: { label: 'Away', color: 'bg-amber' },
  busy: { label: 'Do not disturb', color: 'bg-danger' },
  offline: { label: 'Offline', color: 'bg-faint' },
};

export function StatusDot({ status = 'offline', className = '' }) {
  return <span title={STATUS[status]?.label} className={`inline-block h-2.5 w-2.5 rounded-full ring-2 ring-panel ${STATUS[status]?.color} ${className}`} />;
}

export function Avatar({ user, size = 32, status, className = '' }) {
  const color = user?.avatarColor || '#5eead4';
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} style={{ width: size, height: size }}>
      {user?.avatar ? (
        <img src={user.avatar} alt="" className="h-full w-full rounded-[28%] object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center rounded-[28%] font-bold text-[#0a0e1a]" style={{ background: color, fontSize: size * 0.38 }}>
          {initials(user?.name)}
        </span>
      )}
      {status && <StatusDot status={status} className="absolute -bottom-0.5 -right-0.5" />}
    </span>
  );
}

export const Spinner = ({ className = '' }) => <Loader2 className={`animate-spin text-mute ${className}`} size={18} />;

export function Modal({ title, onClose, children, width = 'max-w-md', footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-[10vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`pop w-full ${width} rounded-2xl border border-line bg-panel shadow-2xl shadow-black/50`}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-base font-bold">{title}</h2>
          <button className="icon-btn -mr-2" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

/** Small popover that closes on outside click / Escape. */
export function Popover({ trigger, children, align = 'left', up = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const down = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const key = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div className={`pop absolute z-40 ${up ? 'bottom-full mb-2' : 'top-full mt-2'} ${align === 'right' ? 'right-0' : 'left-0'} min-w-56 rounded-xl border border-line bg-surface p-1.5 shadow-2xl shadow-black/50`}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}

export const MenuItem = ({ icon: Icon, children, danger, ...props }) => (
  <button {...props} className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] transition hover:bg-raised ${danger ? 'text-danger' : 'text-ink'}`}>
    {Icon && <Icon size={16} className={danger ? '' : 'text-mute'} />}
    {children}
  </button>
);

export function EmptyState({ icon: Icon, title, children }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      {Icon && <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-raised text-brand"><Icon size={22} /></span>}
      <h3 className="text-base font-bold">{title}</h3>
      <p className="max-w-sm text-mute">{children}</p>
    </div>
  );
}

export function Toaster() {
  const { items, dismiss } = useToasts();
  const icons = { success: CheckCircle2, error: AlertCircle, info: Info };
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
      {items.map((t) => {
        const Icon = icons[t.kind] || Info;
        const color = t.kind === 'error' ? 'text-danger' : t.kind === 'success' ? 'text-ok' : 'text-brand';
        return (
          <div key={t.id} className="pop pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-surface p-3 shadow-xl shadow-black/40">
            <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} />
            <p className="flex-1 text-[13.5px]">{t.text}</p>
            <button onClick={() => dismiss(t.id)} className="text-faint hover:text-ink" aria-label="Dismiss"><X size={15} /></button>
          </div>
        );
      })}
    </div>
  );
}

const EMOJIS = ['👍', '❤️', '😂', '🎉', '🙏', '👀', '🔥', '✅', '😮', '😢', '🚀', '💯', '🤔', '👏', '😊', '😍', '🙌', '💡', '⚡', '🐛', '☕', '🎯', '👋', '✨', '😅', '🤝', '👌', '😎', '🥳', '😴', '🤯', '❌'];
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀'];

export function EmojiGrid({ onPick }) {
  return (
    <div className="grid w-60 grid-cols-8 gap-0.5 p-1">
      {EMOJIS.map((e) => (
        <button key={e} onClick={() => onPick(e)} className="h-7 w-7 cursor-pointer rounded-md text-lg transition hover:bg-raised" aria-label={`Emoji ${e}`}>{e}</button>
      ))}
    </div>
  );
}

export const Logo = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
    <circle cx="32" cy="32" r="20" fill="none" stroke="#5eead4" strokeWidth="5" />
    <circle cx="32" cy="32" r="6" fill="#5eead4" />
    <circle cx="52" cy="14" r="5" fill="#f5b84b" />
  </svg>
);
