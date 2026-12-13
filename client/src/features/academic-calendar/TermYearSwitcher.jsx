import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, RotateCcw } from 'lucide-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';

export function TermYearSwitcher() {
  const {
    academicYears,
    selectedYearId,
    selectedTermId,
    selectedSectionId,
    selectedYear,
    selectedTerm,
    currentYearId,
    currentTermId,
    isHistorical,
    isUpcoming,
    isCurrentPeriod,
    selectYearAndTerm,
    hydrateCalendar,
  } = useAppContext();
  const { user } = useAuth();
  const canChangePeriod = ['admin', 'superadmin'].includes(user?.activeRole);
  const calendarQuery = useQuery({
    queryKey: queryKeys.calendarContext(selectedSectionId),
    queryFn: async () => (await api.get('/academic-calendar/context')).data.data,
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (calendarQuery.data) {
      hydrateCalendar(
        calendarQuery.data.academicYears || [],
        calendarQuery.data.sections || [],
        calendarQuery.data
      );
    }
  }, [calendarQuery.data, hydrateCalendar]);

  if (academicYears.length === 0) return null;

  const isCurrentSelection = isCurrentPeriod;
  const currentYear = academicYears.find((year) => Number(year.id) === Number(currentYearId));
  const currentTerm = currentYear?.terms?.find((term) => Number(term.id) === Number(currentTermId));
  const periodLabel = isHistorical ? 'History' : isUpcoming ? 'Upcoming' : 'Current';
  const statusClass = isHistorical
    ? 'bg-amber-50 text-amber-800'
    : isUpcoming
      ? 'bg-stone-100 text-stone-700'
      : 'bg-brand-tint text-brand-primary';

  const handleYearChange = (newYearId) => {
    const year = academicYears.find((item) => Number(item.id) === Number(newYearId));
    const defaultTerm =
      year?.terms?.find((term) => term.is_current) ||
      [...(year?.terms || [])].sort((a, b) => Number(a.term_number) - Number(b.term_number))[0] ||
      null;
    if (defaultTerm) selectYearAndTerm(Number(newYearId), Number(defaultTerm.id));
  };

  return (
    <div className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px]">
      <Calendar className="h-3.5 w-3.5 shrink-0 text-brand-primary" />
      {canChangePeriod ? (
        <>
          <select
            aria-label="Select academic year"
            value={selectedYearId ?? ''}
            onChange={(event) => handleYearChange(Number(event.target.value))}
            className="max-w-24 cursor-pointer bg-transparent font-medium text-stone-700 focus:outline-none sm:max-w-none"
          >
            {academicYears.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name} · {year.is_current ? 'Current' : year.status === 'CLOSED' ? 'Archived' : 'Open'}
              </option>
            ))}
          </select>
          <span className="text-stone-300">/</span>
          <select
            aria-label="Select term"
            value={selectedTermId ?? ''}
            onChange={(event) => {
              if (selectedYearId) {
                selectYearAndTerm(Number(selectedYearId), Number(event.target.value));
              }
            }}
            className="max-w-20 cursor-pointer bg-transparent font-medium text-stone-700 focus:outline-none sm:max-w-none"
          >
            {(selectedYear?.terms || []).map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}{Number(term.id) === Number(currentTermId) ? ' · Current' : ''}
              </option>
            ))}
          </select>
        </>
      ) : (
        <span className="max-w-40 truncate font-medium text-stone-700">
          {selectedYear?.name || 'Academic year unavailable'}
          {selectedTerm ? ` / ${selectedTerm.name}` : ''}
        </span>
      )}
      <span className={`hidden rounded px-2 py-1 text-[9px] font-semibold uppercase tracking-wide sm:inline ${statusClass}`}>
        {periodLabel}
      </span>
      {canChangePeriod && !isCurrentSelection && currentYear && currentTerm && (
        <button
          type="button"
          onClick={() => selectYearAndTerm(Number(currentYear.id), Number(currentTerm.id))}
          aria-label="Return to the current academic year and term"
          title="Return to the current academic year and term"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-brand-primary px-2 text-[10px] font-semibold text-white hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Current</span>
        </button>
      )}
      {selectedYear && selectedTerm && (
        <span className="sr-only" aria-live="polite">
          Viewing {selectedTerm.name}, {selectedYear.name}
        </span>
      )}
    </div>
  );
}
