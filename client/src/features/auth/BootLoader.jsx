import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { notifyError } from '../../lib/notifications';
import { useAppContext } from '../../context/AppContext';
import { getDashboardPathForUser } from './useAuth';

export function BootLoader() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hydrateCalendar } = useAppContext();
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        // Calendar context hydrates in the background; navigation only waits
        // for /auth/me so first paint/routing is not blocked on it. The
        // shell also fetches this context itself if it has not landed yet.
        api.get('/academic-calendar/context').then((res) => {
          const data = res.data?.data;
          if (data) {
            hydrateCalendar(data.academicYears || [], data.sections || [], data);
            qc.setQueryData(queryKeys.calendarContext(null), data);
          }
        }).catch((err) => {
          if (err?.response?.status !== 401) notifyError(err);
        });

        const [meRes] = await Promise.allSettled([api.get('/auth/me')]);

        if (!active) return;

        if (meRes.status === 'rejected' && meRes.reason?.response?.status !== 401) {
          notifyError(meRes.reason);
        }

        if (meRes.status === 'fulfilled' && meRes.value.data?.data?.user) {
          const user = meRes.value.data.data.user;
          qc.setQueryData(queryKeys.authMe('current'), user);
          navigate(user.mustChangePassword ? '/change-password' : getDashboardPathForUser(user), { replace: true });
          return;
        }

        navigate('/portal-select', { replace: true });
      } catch {
        if (!active) return;
        const message = 'Unable to reach server. Please ensure the backend API is running.';
        setErrorMsg(message);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [hydrateCalendar, navigate, qc]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-stone-50 text-stone-900 px-4">
      <div className="flex flex-col items-center text-center mb-6">
        <img
          src="/logo-small.webp"
          alt="St. Peter's Boys Mumias Crest"
          width="80"
          height="80"
          className="w-20 h-20 object-contain mb-3"
        />
        <h1 className="text-lg font-bold text-brand-dark">St. Peter&apos;s Boys Mumias</h1>
        <p className="text-xs text-stone-500">Primary &amp; Junior School • Remedial Portal</p>
      </div>

      {errorMsg ? (
        <div className="max-w-md rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {errorMsg}
        </div>
      ) : (
        <div className="flex items-center gap-2 text-sm text-stone-600">
          <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
          <span>Loading school portal...</span>
        </div>
      )}
    </div>
  );
}
