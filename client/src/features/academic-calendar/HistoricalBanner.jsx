import { Archive, CalendarClock } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';

export function HistoricalBanner() {
  const { isHistorical, isUpcoming, isNextTerm, selectedYear, selectedTerm } = useAppContext();
  const { user } = useAuth();

  if ((!isHistorical && !isUpcoming) || !selectedYear || !selectedTerm) return null;

  const isCalendarAdministrator = ['admin', 'superadmin'].includes(user?.activeRole);
  const canPrepareNextTerm = isCalendarAdministrator && isUpcoming && isNextTerm;
  const isFuture = isUpcoming;

  return (
    <div
      className={`rounded-lg border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
        isFuture
          ? 'bg-brand-tint border-brand-200 text-brand-900'
          : 'bg-amber-50 border-amber-300 text-amber-900'
      }`}
    >
      <div className="flex items-center gap-2">
        {isFuture
          ? <CalendarClock className="w-4 h-4 shrink-0 text-brand-primary" />
          : <Archive className="w-4 h-4 shrink-0 text-amber-700" />}
        <span>
          <strong>
            {isFuture ? 'Upcoming Term' : 'Historical Term'} ({selectedYear.name} — {selectedTerm.name}):
          </strong>{' '}
          {isFuture
            ? canPrepareNextTerm
              ? 'Administrators can prepare lessons and timetable assignments for the next term.'
              : 'Upcoming periods are read-only until they become current.'
            : 'Read-only view. Past attendance, payments, and enrollments are preserved.'}
        </span>
      </div>
      <span className="font-semibold text-[11px]">
        {isFuture && canPrepareNextTerm ? 'Preparation Mode' : 'Read-Only'}
      </span>
    </div>
  );
}
