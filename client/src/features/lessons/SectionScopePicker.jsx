import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queryClient';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';

export function useSectionScope() {
  const {
    sections,
    selectedSectionId,
    selectSection,
    hydrateCalendar,
  } = useAppContext();
  const { user } = useAuth();
  const calendarQuery = useQuery({
    queryKey: queryKeys.calendarContext(selectedSectionId),
    queryFn: async () => (await api.get('/academic-calendar/context')).data.data,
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

  const authScope = user?.authScope;
  const allowedKey = !authScope
    ? ''
    : authScope.isUnrestricted
      ? 'ALL'
      : (authScope.sectionAccessIds || authScope.sectionIds || []).join(',');
  const availableSections = useMemo(() => {
    if (!authScope) return [];
    const allowedIds = authScope.isUnrestricted
      ? sections.map((section) => Number(section.id))
      : (authScope.sectionAccessIds || authScope.sectionIds || []).map(Number);
    return sections.filter((section) => allowedIds.includes(Number(section.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, allowedKey]);

  return {
    availableSections,
    selectedSectionId,
    selectSection,
    calendarLoading: calendarQuery.isLoading,
    calendarError: calendarQuery.isError,
  };
}

export function SectionScopePicker({ sections, selectedSectionId, onSelect }) {
  if (sections.length < 2) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-stretch gap-1.5" aria-label="Filter by section">
      <span className="mr-1 self-center text-[11px] font-medium text-stone-500">Section</span>
      <button
        type="button"
        aria-pressed={!selectedSectionId}
        onClick={() => onSelect(null)}
        className={`rounded-lg border px-3 py-1.5 text-left transition-colors ${
          !selectedSectionId
            ? 'border-brand-primary bg-brand-primary text-white'
            : 'border-stone-200 bg-white text-stone-600 hover:border-brand-700'
        }`}
      >
        <span className="block text-[11px] font-medium leading-tight">All permitted</span>
        <span className={`block text-[10px] leading-tight ${!selectedSectionId ? 'text-brand-100' : 'text-stone-400'}`}>
          Every section
        </span>
      </button>
      {sections.map((section) => {
        const isSelected = Number(selectedSectionId) === Number(section.id);
        return (
          <button
            key={section.id}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(section.id)}
            className={`rounded-lg border px-3 py-1.5 text-left transition-colors ${
              isSelected
                ? 'border-brand-primary bg-brand-primary text-white'
                : 'border-stone-200 bg-white text-stone-600 hover:border-brand-700'
            }`}
          >
            <span className="block text-[11px] font-medium leading-tight">
              {section.code === 'PRIMARY' ? 'Primary' : section.code === 'JSS' ? 'JSS' : section.name}
            </span>
            <span className={`block text-[10px] leading-tight ${isSelected ? 'text-brand-100' : 'text-stone-400'}`}>
              {section.code === 'PRIMARY' || section.code === 'JSS' ? section.name : section.code}
            </span>
          </button>
        );
      })}
    </div>
  );
}
