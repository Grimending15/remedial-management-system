import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from './useAuth';
import { getRememberedIdentifier } from './loginStorage';

const REMEMBER_KEY = 'spbm_parent_identifier';

export function ParentLoginForm() {
  const { loginParent } = useAuth();
  const savedIdentifier = getRememberedIdentifier(REMEMBER_KEY);
  const [identifier, setIdentifier] = useState(savedIdentifier);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(Boolean(savedIdentifier));
  const showPhonePrefix = !/[a-z@]/i.test(identifier);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (rememberMe) {
      localStorage.setItem(REMEMBER_KEY, identifier.trim());
    } else {
      localStorage.removeItem(REMEMBER_KEY);
    }
    loginParent.mutate({ identifier: identifier.trim(), password, rememberMe });
  };

  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-stone-200 rounded-lg p-7 border-t-2 border-t-gold-500">
        <Link
          to="/portal-select"
          className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-brand-primary mb-5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Portals
        </Link>

        <div className="flex items-center gap-3 mb-6">
          <img
            src="/logo-small.webp"
            alt="St. Peter's Boys Mumias Crest"
            width="48"
            height="48"
            className="w-12 h-12 object-contain"
          />
          <div>
            <h1 className="text-lg font-bold text-stone-900">Parent Sign In</h1>
            <p className="text-xs text-stone-500">St. Peter&apos;s Boys Mumias</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Phone Number or Email
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="0711111111, +254711111111, or email"
              className="w-full rounded-lg bg-white border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-2 focus:ring-brand-primary/20"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Password</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-lg bg-white border border-stone-300 pl-3 pr-10 py-2 text-sm text-stone-900 placeholder-stone-400 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-2 focus:ring-brand-primary/20"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-stone-500">
              First sign-in: use your phone number starting with 07 as the temporary password. After changing it, use your new password.
            </p>
          </div>

          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-xs text-stone-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-stone-300 text-brand-primary focus:ring-brand-700"
              />
              Remember me on this device
            </label>
          </div>

          <button
            type="submit"
            disabled={loginParent.isPending}
            className="w-full rounded-lg bg-brand-primary hover:bg-brand-dark disabled:opacity-60 text-white font-medium py-2.5 text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {loginParent.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            Sign In
          </button>
        </form>

      </div>
    </div>
  );
}
