import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { useAuth } from './useAuth';

export function ChangePasswordPage() {
  const { user, changePassword } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const submit = (event) => {
    event.preventDefault();
    if (newPassword.length < 8 || newPassword !== confirmPassword) return;
    changePassword.mutate({ newPassword });
  };

  return (
    <main className="min-h-screen bg-stone-50 px-4 py-8 flex items-center justify-center">
      <section className="w-full max-w-md rounded-lg border border-stone-200 border-t-2 border-t-gold-500 bg-white p-6 sm:p-8">
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-md bg-brand-tint text-brand-primary">
          <KeyRound className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-bold text-stone-900">Set a new password</h1>
        <p className="mt-2 text-sm text-stone-600">
          Welcome{user?.fullName ? `, ${user.fullName}` : ''}. For your security, choose a password with at least eight characters before continuing.
        </p>

        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block text-xs font-medium text-stone-700">
            New password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
            />
          </label>
          <label className="block text-xs font-medium text-stone-700">
            Confirm new password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
            />
          </label>
          {mismatch && <p className="text-xs text-red-700">Passwords do not match.</p>}
          <button
            type="submit"
            disabled={changePassword.isPending || newPassword.length < 8 || newPassword !== confirmPassword}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 py-2.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50"
          >
            {changePassword.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Update password
          </button>
        </form>
      </section>
    </main>
  );
}
