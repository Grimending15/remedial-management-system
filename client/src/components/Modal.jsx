import { useEffect } from 'react';
import { X } from 'lucide-react';

// Shared modal shell for dashboard CRUD forms.
// Renders nothing when `open` is false; closes on backdrop click,
// close button, or Escape. The wrapped <form> keeps its own handlers.
export function Modal({ open, onClose, title, labelledBy, children, wide = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : title}
        aria-labelledby={labelledBy}
        className={`max-h-[85vh] w-full overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-sm shadow-stone-900/5 ${wide ? 'max-w-2xl' : 'max-w-lg'}`}
      >
        {title && (
          <header className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
            <h3 className="text-sm font-bold text-stone-900">{title}</h3>
            <button
              type="button"
              aria-label="Close form"
              onClick={() => onClose?.()}
              className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
        )}
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
