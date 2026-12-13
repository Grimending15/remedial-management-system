import { Link } from 'react-router-dom';
import { Users, ShieldCheck, ChevronRight } from 'lucide-react';

export function PortalSelector() {
  return (
    <div className="min-h-screen bg-stone-50 flex flex-col items-center justify-center p-6">
      <div className="max-w-2xl w-full">
        <div className="text-center mb-8">
          <img
            src="/logo-small.webp"
            alt="St. Peter's Boys Mumias Crest"
            width="96"
            height="96"
            className="w-24 h-24 object-contain mx-auto mb-3"
          />
          <h1 className="text-2xl font-bold text-brand-950">
            St. Peter&apos;s Boys Mumias
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Primary &amp; Junior School • Remedial Management Portal
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Link
            to="/login/parent"
            className="group rounded-lg border border-stone-200 bg-white p-6 hover:border-brand-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="w-10 h-10 rounded-md bg-brand-tint border border-brand-200 flex items-center justify-center">
                <Users className="w-5 h-5 text-brand-primary" />
              </div>
              <ChevronRight className="w-4 h-4 text-stone-400 group-hover:text-brand-primary" />
            </div>
            <h2 className="text-base font-semibold text-stone-900 mb-1">Parent Portal</h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              Sign in with your phone number or email to view your boy&apos;s remedial attendance,
              fee records, and term history.
            </p>
          </Link>

          <Link
            to="/login/staff"
            className="group rounded-lg border border-stone-200 bg-white p-6 hover:border-brand-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="w-10 h-10 rounded-md bg-brand-tint border border-brand-200 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-brand-primary" />
              </div>
              <ChevronRight className="w-4 h-4 text-stone-400 group-hover:text-brand-primary" />
            </div>
            <h2 className="text-base font-semibold text-stone-900 mb-1">Staff Portal</h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              Sign in with your school email or staff number for administration, attendance, fees,
              and learner progression.
            </p>
          </Link>
        </div>

        <p className="text-center text-xs text-stone-400 mt-8">
          &ldquo;The Future Is Here&rdquo; • St. Peter&apos;s Boys Mumias
        </p>
        <p className="text-center text-xs text-stone-500 mt-2">
          <Link to="/privacy" className="hover:underline">Privacy Policy</Link>
          {' · '}
          <Link to="/terms" className="hover:underline">Terms of Service</Link>
        </p>
      </div>
    </div>
  );
}
