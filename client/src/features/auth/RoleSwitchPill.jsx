import { useState, useRef, useEffect } from 'react';
import { ArrowLeftRight, ChevronDown, Check, Loader2 } from 'lucide-react';
import { useAuth } from './useAuth';

export function RoleSwitchPill() {
  const { user, switchRole } = useAuth();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  if (!user || user.userType !== 'STAFF') return null;

  const roles = user.roles || [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={switchRole.isPending}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Current role: ${user.activeRoleName}. Switch role`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition-colors hover:border-brand-200 hover:bg-brand-tint/50 cursor-pointer disabled:opacity-60"
      >
        {switchRole.isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-primary" />
        ) : (
          <ArrowLeftRight className="h-3.5 w-3.5 text-brand-primary" />
        )}
        <span className="max-w-24 truncate font-medium text-stone-700 sm:max-w-none">{user.activeRoleName}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-stone-400 transition-transform duration-200 ${
          open ? 'rotate-180' : ''
        }`} />
      </button>

      <div
        role="menu"
        aria-label="Switch role"
        aria-hidden={!open}
        className={`absolute right-0 z-50 mt-2 w-52 origin-top-right rounded-lg border border-stone-200 bg-white py-1 shadow-sm shadow-stone-900/5 transition-[opacity,transform,visibility] duration-150 ease-out motion-reduce:transition-none ${
          open ? 'visible translate-y-0 scale-100 opacity-100' : 'invisible -translate-y-1 scale-[0.98] opacity-0'
        }`}
      >
          <div className="border-b border-stone-100 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Switch Role
          </div>
          {roles.map((role) => {
            const isActive = role.slug === user.activeRole;
            return (
              <button
                key={role.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  if (!isActive) {
                    switchRole.mutate(role.slug);
                  }
                }}
                className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition-colors hover:bg-stone-50 cursor-pointer ${
                  isActive ? 'bg-brand-tint font-semibold text-brand-dark' : 'text-stone-700'
                }`}
              >
                <span>{role.name}</span>
                {isActive && <Check className="h-3.5 w-3.5 text-brand-primary" />}
              </button>
            );
          })}
      </div>
    </div>
  );
}
