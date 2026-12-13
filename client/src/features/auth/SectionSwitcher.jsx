import { useEffect, useMemo } from 'react';
import { Layers } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from './useAuth';

export function SectionSwitcher() {
  const { sections, selectedSectionId, selectSection } = useAppContext();
  const { user } = useAuth();

  const allowedSectionIds = useMemo(
    () => (user?.authScope?.isUnrestricted
      ? sections.map((section) => Number(section.id))
      : (user?.authScope?.sectionAccessIds || user?.authScope?.sectionIds || []).map(Number)),
    [sections, user?.authScope?.isUnrestricted, user?.authScope?.sectionAccessIds, user?.authScope?.sectionIds]
  );

  const availableSections = useMemo(
    () => sections.filter((section) => allowedSectionIds.includes(Number(section.id))),
    [sections, allowedSectionIds]
  );
  const requiresSectionChoice = !user?.authScope?.isUnrestricted && availableSections.length > 1;

  useEffect(() => {
    if (selectedSectionId && !availableSections.some((section) => Number(section.id) === Number(selectedSectionId))) {
      selectSection(null);
    } else if (availableSections.length === 1 && Number(selectedSectionId) !== Number(availableSections[0].id)) {
      selectSection(Number(availableSections[0].id));
    }
  }, [availableSections, selectedSectionId, selectSection]);

  if (!user || availableSections.length <= 1) return null;

  return (
    <div className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] transition-colors hover:border-brand-200">
      <Layers className="h-3.5 w-3.5 shrink-0 text-brand-primary" />
      <span className="hidden font-medium text-stone-500 sm:inline">Section</span>
      <select
        aria-label="Select school section"
        value={selectedSectionId ?? ''}
        onChange={(e) => selectSection(e.target.value ? Number(e.target.value) : null)}
        className="max-w-32 cursor-pointer bg-transparent font-medium text-stone-700 focus:outline-none sm:max-w-none"
      >
        {user?.authScope?.isUnrestricted
          ? <option value="">All permitted sections</option>
          : <option value="" disabled>{requiresSectionChoice ? 'Choose section' : 'Section'}</option>}
        {availableSections.map((sec) => (
          <option key={sec.id} value={sec.id}>
            {sec.name} ({sec.code})
          </option>
        ))}
      </select>
    </div>
  );
}
