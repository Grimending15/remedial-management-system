const { AppError } = require('./errorHandler');
const { Section } = require('../../database/models');
const { getCalendarState } = require('../../domains/academic-calendar/calendarService');

function isCalendarAdministrator(req) {
  return ['admin', 'superadmin'].includes(req.user?.activeRole);
}

async function temporalContext(req, _res, next) {
  try {
    const calendarState = await getCalendarState({ synchronize: Boolean(req.user) });
    // Remedial clerks may choose a period for read-only payments views
    // (their Academic Years & Terms page); writes always stay on the
    // current period because this only applies to GET requests.
    const canChoosePeriod = isCalendarAdministrator(req)
      || (req.user?.activeRole === 'remedial_clerk' && req.method === 'GET');
    const rawYearId = canChoosePeriod
      ? req.headers['x-academic-year-id'] || req.query.academicYearId
      : null;
    const rawTermId = canChoosePeriod
      ? req.headers['x-term-id'] || req.query.termId
      : null;
    let selectedPeriod = null;
    let yearOnly = null;

    if (rawTermId) {
      const termId = Number(rawTermId);
      if (!Number.isInteger(termId) || termId < 1) {
        return next(new AppError('Invalid term scope', 400, 'INVALID_TERM'));
      }
      selectedPeriod = calendarState.periods.find((period) => period.termId === termId) || null;
      if (!selectedPeriod) {
        // Stale/missing term id (e.g. deleted term) - fall back to default period.
        selectedPeriod = calendarState.periods.find(
          (period) => period.termId === calendarState.currentTerm?.id
        ) || calendarState.periods.find(
          (period) => period.termId === calendarState.defaultTermId
        ) || null;
      }
      if (selectedPeriod && rawYearId && Number(rawYearId) !== selectedPeriod.yearId) {
        // Stale year header - ignore mismatch and use the resolved term's year.
        selectedPeriod = selectedPeriod;
      }
    } else if (rawYearId) {
      const yearId = Number(rawYearId);
      if (!Number.isInteger(yearId) || yearId < 1) {
        return next(new AppError('Invalid academic year scope', 400, 'INVALID_ACADEMIC_YEAR'));
      }
      const yearPeriods = calendarState.periods.filter((period) => period.yearId === yearId);
      if (!yearPeriods.length) {
        // Year exists but has no terms configured yet: scope to that year
        // with no term instead of silently falling back to another period.
        yearOnly = calendarState.academicYears.find((year) => Number(year.id) === yearId) || null;
        if (!yearOnly) {
          selectedPeriod = calendarState.periods.find(
            (period) => period.termId === calendarState.currentTerm?.id
          ) || calendarState.periods.find(
            (period) => period.termId === calendarState.defaultTermId
          ) || null;
        }
      } else {
        selectedPeriod = yearPeriods.find((period) => period.termId === calendarState.currentTerm?.id)
          || yearPeriods.find((period) => period.termId === calendarState.defaultTermId)
          || yearPeriods[0];
      }
    } else {
      selectedPeriod = calendarState.periods.find(
        (period) => period.termId === calendarState.currentTerm?.id
      ) || calendarState.periods.find(
        (period) => period.termId === calendarState.defaultTermId
      ) || null;
    }

    const rawSectionId = req.headers['x-section-id'] || req.query.sectionId;
    let section = null;
    if (rawSectionId) {
      const sectionId = Number(rawSectionId);
      if (!Number.isInteger(sectionId) || sectionId < 1) {
        return next(new AppError('Invalid section scope', 400, 'INVALID_SECTION'));
      }
      section = await Section.findByPk(sectionId);
      if (!section) {
        // Stale section id - ignore and continue without section scope.
        section = null;
      }
    }

    const selectedYear = selectedPeriod
      ? calendarState.academicYears.find((year) => Number(year.id) === selectedPeriod.yearId)
      : yearOnly;
    const selectedTerm = selectedYear?.terms.find(
      (term) => Number(term.id) === selectedPeriod.termId
    ) || null;
    const isCurrent =
      selectedPeriod?.yearId === Number(calendarState.currentYear?.id) &&
      selectedPeriod?.termId === Number(calendarState.currentTerm?.id);
    const isNextTerm =
      selectedPeriod?.yearId === calendarState.nextYearId &&
      selectedPeriod?.termId === calendarState.nextTermId;
    const isUpcoming = Boolean(
      !isCurrent &&
      selectedPeriod &&
      (selectedPeriod.yearStartDate > calendarState.today ||
        selectedPeriod.termStartDate > calendarState.today)
    );
    const isHistorical = Boolean(
      !isCurrent &&
      selectedPeriod &&
      (selectedPeriod.yearEndDate < calendarState.today ||
        selectedPeriod.termEndDate < calendarState.today)
    ) || Boolean(
      !selectedPeriod &&
      yearOnly &&
      String(yearOnly.end_date).slice(0, 10) < calendarState.today
    );

    req.calendarState = calendarState;
    req.temporalContext = {
      academicYearId: selectedPeriod?.yearId || (yearOnly ? Number(yearOnly.id) : null),
      academicYear: selectedYear
        ? {
            id: selectedYear.id,
            name: selectedYear.name,
            yearNumber: selectedYear.year_number,
            isCurrent,
            status: selectedYear.status,
          }
        : null,
      termId: selectedPeriod?.termId || null,
      term: selectedTerm
        ? {
            id: selectedTerm.id,
            name: selectedTerm.name,
            termNumber: selectedTerm.term_number,
            isCurrent,
            status: selectedTerm.status,
            startDate: selectedTerm.start_date,
            endDate: selectedTerm.end_date,
          }
        : null,
      sectionId: section ? section.id : null,
      section: section
        ? { id: section.id, code: section.code, name: section.name }
        : null,
      isCurrent,
      isHistorical,
      isUpcoming,
      manualOverride: calendarState.manualOverride,
      isNextTerm,
      today: calendarState.today,
      currentAcademicYearId: calendarState.currentYear?.id || null,
      currentTermId: calendarState.currentTerm?.id || null,
      nextAcademicYearId: calendarState.nextYearId,
      nextTermId: calendarState.nextTermId,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

function requireWritableAcademicPeriod({ allowNextTerm = false } = {}) {
  return function writableAcademicPeriod(req, _res, next) {
    const context = req.temporalContext;
    if (context?.isCurrent) return next();
    if (
      allowNextTerm &&
      context?.isNextTerm &&
      context?.isUpcoming &&
      isCalendarAdministrator(req)
    ) {
      return next();
    }
    if (context?.isHistorical) {
      return next(
        new AppError(
          'Past academic years and terms are read-only and cannot be changed.',
          403,
          'HISTORICAL_READ_ONLY'
        )
      );
    }
    if (context?.isUpcoming) {
      return next(
        new AppError(
          allowNextTerm
            ? 'Only administrators can prepare timetable and lesson records for the next term.'
            : 'Records can only be created or changed in the current academic year and term.',
          403,
          'UPCOMING_PERIOD_READ_ONLY'
        )
      );
    }
    return next(
      new AppError(
        'There is no active academic term for this date. Check the academic calendar dates.',
        409,
        'CURRENT_TERM_NOT_CONFIGURED'
      )
    );
  };
}

module.exports = { temporalContext, requireWritableAcademicPeriod };
