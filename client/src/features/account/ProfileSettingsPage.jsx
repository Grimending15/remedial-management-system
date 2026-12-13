import { useState } from 'react';
import { KeyRound, UserRound } from 'lucide-react';
import { useAuth } from '../auth/useAuth';

const inputClass =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:ring-2 focus:ring-brand-700/10';

export function ProfileSettingsPage({ mode }) {
  const { user, updateProfile, changePassword } = useAuth();
  const [profile, setProfile] = useState({
    fullName: user?.fullName || '',
    email: user?.email || '',
    phone: user?.phone || '',
    gender: user?.gender || 'MALE',
  });
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const mismatch =
    passwords.confirmPassword.length > 0 && passwords.newPassword !== passwords.confirmPassword;

  const submitProfile = (event) => {
    event.preventDefault();
    updateProfile.mutate({
      fullName: profile.fullName.trim(),
      email: profile.email.trim(),
      phone: profile.phone.trim(),
      gender: profile.gender,
    });
  };

  const submitPassword = (event) => {
    event.preventDefault();
    if (passwords.newPassword.length < 8 || passwords.newPassword !== passwords.confirmPassword) return;
    changePassword.mutate({
      currentPassword: passwords.currentPassword,
      newPassword: passwords.newPassword,
    });
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <header>
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-primary">
          Account
        </div>
        <h2 className="mt-1 text-xl font-bold tracking-tight text-stone-900">
          {mode === 'profile' ? 'Edit profile' : 'Settings'}
        </h2>
        <p className="mt-1 text-sm text-stone-500">
          {mode === 'profile'
            ? 'Keep your contact details up to date.'
            : 'Manage your sign-in security and account preferences.'}
        </p>
      </header>

      {mode === 'profile' ? (
        <form onSubmit={submitProfile} className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-6 flex items-center gap-3 border-b border-stone-100 pb-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-tint text-brand-primary">
              <UserRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-stone-900">Personal information</h3>
              <p className="text-xs text-stone-500">Used for account identification and contact.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 max-w-md">
            <label className="text-xs font-medium text-stone-700">
              Full name
              <input
                type="text"
                required
                autoComplete="name"
                value={profile.fullName}
                onChange={(event) => setProfile({ ...profile, fullName: event.target.value })}
                className={inputClass}
              />
            </label>
            <label className="text-xs font-medium text-stone-700">
              Email address
              <input
                type="email"
                required={user?.userType === 'STAFF'}
                autoComplete="email"
                value={profile.email}
                onChange={(event) => setProfile({ ...profile, email: event.target.value })}
                className={inputClass}
              />
            </label>
            <label className="text-xs font-medium text-stone-700">
              Phone number
              <input
                type="tel"
                required
                autoComplete="tel"
                value={profile.phone}
                onChange={(event) => setProfile({ ...profile, phone: event.target.value })}
                className={inputClass}
              />
              <span className="mt-1 block text-[11px] font-normal text-stone-500">
                Stored in normalized Kenya format.
              </span>
            </label>
            <label className="text-xs font-medium text-stone-700">
              Gender
              <select
                value={profile.gender || 'MALE'}
                onChange={(event) => setProfile({ ...profile, gender: event.target.value })}
                className={inputClass}
              >
                <option value="MALE">Male (Mr.)</option>
                <option value="FEMALE">Female (Mrs.)</option>
              </select>
            </label>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={updateProfile.isPending}
              className="rounded-lg bg-brand-primary px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-brand-dark disabled:opacity-50"
            >
              {updateProfile.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      ) : (
        <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-6 flex items-center gap-3 border-b border-stone-100 pb-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-tint text-brand-primary">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-stone-900">Password &amp; security</h3>
              <p className="text-xs text-stone-500">Choose a unique password with at least eight characters.</p>
            </div>
          </div>

          <form onSubmit={submitPassword} className="space-y-4">
            <label className="block text-xs font-medium text-stone-700">
              Current password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={passwords.currentPassword}
                onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })}
                className={inputClass}
              />
            </label>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-stone-700">
                New password
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={passwords.newPassword}
                  onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="block text-xs font-medium text-stone-700">
                Confirm new password
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={passwords.confirmPassword}
                  onChange={(event) => setPasswords({ ...passwords, confirmPassword: event.target.value })}
                  className={inputClass}
                />
              </label>
            </div>
            {mismatch && <p className="text-xs text-red-700">Passwords do not match.</p>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={
                  changePassword.isPending ||
                  passwords.newPassword.length < 8 ||
                  passwords.newPassword !== passwords.confirmPassword
                }
                className="rounded-lg bg-brand-primary px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-brand-dark disabled:opacity-50"
              >
                {changePassword.isPending ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
