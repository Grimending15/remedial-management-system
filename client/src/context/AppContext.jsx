import { createContext, useContext, useState, useCallback, useMemo, useEffect } from 'react';
import { setTemporalHeaders } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryClient';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [academicYears, setAcademicYears] = useState([]);
  const [sections, setSections] = useState([]);
  const [selectedYearId, setSelectedYearId] = useState(null);
  const [selectedTermId, setSelectedTermId] = useState(null);
  const [selectedSectionId, setSelectedSectionId] = useState(null);
  const [currentYearId, setCurrentYearId] = useState(null);
  const [currentTermId, setCurrentTermId] = useState(null);
  const [nextYearId, setNextYearId] = useState(null);
  const [nextTermId, setNextTermId] = useState(null);
  const [calendarDate, setCalendarDate] = useState(null);

  // Invalidate relevant queries when section changes
  useEffect(() => {
    if (selectedSectionId === null) return;
    queryClient.invalidateQueries({
      predicate: (query) => {
        const key = query.queryKey;
        return (
          Array.isArray(key) &&
          (key[0] === 'remedial' || key[0] === 'academics' || key[0] === 'learners' || key[0] === 'lessons' || key[0] === 'admin')
        );
      },
    });
  }, [selectedSectionId]);

  // Invalidate when year/term changes
  useEffect(() => {
    if (selectedYearId === null || selectedTermId === null) return;
    queryClient.invalidateQueries({
      predicate: (query) => {
        const key = query.queryKey;
        return (
          Array.isArray(key) &&
          (key[0] === 'remedial' || key[0] === 'academics' || key[0] === 'learners' || key[0] === 'lessons' || key[0] === 'academic-calendar' || key[0] === 'admin')
        );
      },
    });
  }, [selectedYearId, selectedTermId]);

  const hydrateCalendar = useCallback((years, secs, state = {}) => {
    setAcademicYears(years);
    setSections(secs);

    const activeYearId = state.currentYear?.id ?? null;
    const activeTermId = state.currentTerm?.id ?? null;
    const defaultYearId = state.defaultAcademicYearId ?? activeYearId;
    const defaultTermId = state.defaultTermId ?? activeTermId;
    const followsCurrentPeriod =
      currentYearId !== null &&
      currentTermId !== null &&
      Number(selectedYearId) === Number(currentYearId) &&
      Number(selectedTermId) === Number(currentTermId);
    const selectedPeriodExists = years.some((year) =>
      Number(year.id) === Number(selectedYearId) &&
      (year.terms || []).some((term) => Number(term.id) === Number(selectedTermId))
    );

    setCurrentYearId(activeYearId);
    setCurrentTermId(activeTermId);
    setNextYearId(state.nextAcademicYearId ?? null);
    setNextTermId(state.nextTermId ?? null);
    setCalendarDate(state.calendarDate ?? null);
    setSelectedYearId((prev) => {
      const nextY = !prev || followsCurrentPeriod || !selectedPeriodExists
        ? defaultYearId
        : prev;
      setTemporalHeaders({ academicYearId: nextY });
      return nextY;
    });
    setSelectedTermId((prev) => {
      const nextT = !prev || followsCurrentPeriod || !selectedPeriodExists
        ? defaultTermId
        : prev;
      setTemporalHeaders({ termId: nextT });
      return nextT;
    });
  }, [currentTermId, currentYearId, selectedTermId, selectedYearId]);

  const selectYearAndTerm = useCallback((yearId, termId) => {
    setSelectedYearId(yearId);
    setSelectedTermId(termId);
    setTemporalHeaders({ academicYearId: yearId, termId });
  }, []);

  const selectSection = useCallback((sectionId) => {
    setSelectedSectionId(sectionId);
    setTemporalHeaders({ sectionId });
  }, []);

  const selectedYear = useMemo(
    () => academicYears.find((y) => y.id === selectedYearId) || null,
    [academicYears, selectedYearId]
  );

  const selectedTerm = useMemo(
    () => selectedYear?.terms?.find((t) => t.id === selectedTermId) || null,
    [selectedYear, selectedTermId]
  );

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === selectedSectionId) || null,
    [sections, selectedSectionId]
  );

  const isCurrentPeriod =
    String(selectedYearId) === String(currentYearId) &&
    String(selectedTermId) === String(currentTermId) &&
    currentYearId !== null &&
    currentTermId !== null;
  const isNextTerm =
    String(selectedYearId) === String(nextYearId) &&
    String(selectedTermId) === String(nextTermId) &&
    nextYearId !== null &&
    nextTermId !== null;
  const isUpcoming = Boolean(
    !isCurrentPeriod &&
    selectedYear &&
    selectedTerm &&
    calendarDate &&
    (String(selectedYear.start_date) > calendarDate ||
      String(selectedTerm.start_date) > calendarDate)
  );
  const isHistorical = Boolean(
    !isCurrentPeriod &&
    selectedYear &&
    selectedTerm &&
    calendarDate &&
    (String(selectedYear.end_date) < calendarDate ||
      String(selectedTerm.end_date) < calendarDate)
  );

  const value = useMemo(
    () => ({
      academicYears,
      sections,
      currentYearId,
      currentTermId,
      nextYearId,
      nextTermId,
      calendarDate,
      selectedYearId,
      selectedTermId,
      selectedSectionId,
      selectedYear,
      selectedTerm,
      selectedSection,
      isHistorical,
      isUpcoming,
      isCurrentPeriod,
      isNextTerm,
      hydrateCalendar,
      selectYearAndTerm,
      selectSection,
    }),
    [
      academicYears,
      sections,
      currentYearId,
      currentTermId,
      nextYearId,
      nextTermId,
      calendarDate,
      selectedYearId,
      selectedTermId,
      selectedSectionId,
      selectedYear,
      selectedTerm,
      selectedSection,
      isHistorical,
      isUpcoming,
      isCurrentPeriod,
      isNextTerm,
      hydrateCalendar,
      selectYearAndTerm,
      selectSection,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider');
  }
  return ctx;
}
