import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatWeekRange, getSchoolTodayIso } from '../../lib/dateTime';

/**
 * Weekly-only navigator shared by Timetable and Lessons.
 * Operates in Africa/Nairobi time via termWeeks and never offers an "All weeks" option.
 */
export function WeekNavigator({
  termWeeks = [],
  selectedWeek,
  onSelectWeek,
  termStartDate,
  termEndDate,
}) {
  if (!termWeeks.length) return null;

  const todayIso = getSchoolTodayIso();
  const currentTermWeek =
    termWeeks.find((w) => todayIso >= w.weekStartDate && todayIso <= w.weekEndDate) ||
    termWeeks[0];

  const activeWeekNumber = Number(selectedWeek) || currentTermWeek.weekNumber;
  const activeIndex = Math.max(
    0,
    termWeeks.findIndex((w) => w.weekNumber === activeWeekNumber)
  );
  const activeWeek = termWeeks[activeIndex] || termWeeks[0];
  const isCurrentWeek = activeWeek.weekNumber === currentTermWeek.weekNumber;

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < termWeeks.length - 1;

  const handleDatePick = (pickedIso) => {
    if (!pickedIso) return;
    const matched = termWeeks.find(
      (w) => pickedIso >= w.weekStartDate && pickedIso <= w.weekEndDate
    );
    if (matched) {
      onSelectWeek(matched.weekNumber);
      return;
    }
    if (pickedIso < termWeeks[0].weekStartDate) {
      onSelectWeek(termWeeks[0].weekNumber);
    } else {
      onSelectWeek(termWeeks[termWeeks.length - 1].weekNumber);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 p-0.5">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => hasPrev && onSelectWeek(termWeeks[activeIndex - 1].weekNumber)}
            aria-label="Previous week"
            className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Previous</span>
          </button>

          <select
            value={activeWeek.weekNumber}
            onChange={(e) => onSelectWeek(Number(e.target.value))}
            aria-label="Select week"
            className="min-h-[32px] bg-transparent px-2 py-1 text-xs font-semibold text-stone-900 focus:outline-none"
          >
            {termWeeks.map((week) => (
              <option key={week.weekNumber} value={week.weekNumber}>
                Week {week.weekNumber}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => hasNext && onSelectWeek(termWeeks[activeIndex + 1].weekNumber)}
            aria-label="Next week"
            className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-tint px-2.5 py-1.5 text-xs font-semibold tabular-nums text-brand-dark">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-brand-primary" />
          <span>{formatWeekRange(activeWeek.startDate, activeWeek.endDate)}</span>
        </span>

        {!isCurrentWeek && (
          <button
            type="button"
            onClick={() => onSelectWeek(currentTermWeek.weekNumber)}
            className="min-h-[32px] rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-primary hover:bg-brand-tint"
          >
            Current week
          </button>
        )}
      </div>

      <label className="flex items-center gap-1.5 text-[11px] font-medium text-stone-600">
        <span className="hidden sm:inline">Jump to date</span>
        <input
          type="date"
          value={activeWeek.startDate}
          min={termStartDate ? String(termStartDate).slice(0, 10) : undefined}
          max={termEndDate ? String(termEndDate).slice(0, 10) : undefined}
          onChange={(e) => handleDatePick(e.target.value)}
          aria-label="Select date to jump to week"
          className="min-h-[32px] rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700"
        />
      </label>
    </div>
  );
}
