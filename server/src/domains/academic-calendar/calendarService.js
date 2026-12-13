const { Op } = require('sequelize');
const { sequelize } = require('../../config/db');
const { AcademicYear, Term } = require('../../database/models');
const { progressCohortToNextYear } = require('../learners/annualProgressionService');
const { AppError } = require('../../shared/middleware/errorHandler');

function getSchoolDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function loadCalendar(transaction = null, lock = false) {
  const options = transaction ? { transaction } : {};
  if (lock && transaction) options.lock = transaction.LOCK.UPDATE;
  const [years, terms] = await Promise.all([
    AcademicYear.findAll({ order: [['year_number', 'ASC']], ...options }),
    Term.findAll({ order: [['term_number', 'ASC']], ...options }),
  ]);
  const termsByYear = new Map();
  for (const term of terms) {
    const list = termsByYear.get(Number(term.academic_year_id)) || [];
    list.push(term);
    termsByYear.set(Number(term.academic_year_id), list);
  }
  const periods = years.flatMap((year) =>
    (termsByYear.get(Number(year.id)) || [])
      .sort((left, right) => Number(left.term_number) - Number(right.term_number))
      .map((term) => ({ year, term }))
  );
  return { years, terms, periods };
}

function computeTermWeeks(term) {
  const parse = (value) => {
    const text = String(value || '').slice(0, 10);
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  };
  const format = (date) => date.toISOString().slice(0, 10);
  const start = parse(term.start_date);
  const end = parse(term.end_date);
  if (!start || !end || end < start) return [];
  const dayLabels = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const weeks = [];
  let weekNumber = 1;
  for (let cursor = new Date(firstSunday); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    const weekEnd = new Date(cursor);
    weekEnd.setUTCDate(cursor.getUTCDate() + 6);
    const clippedStart = cursor < start ? start : cursor;
    const clippedEnd = weekEnd > end ? end : weekEnd;
    const days = dayLabels
      .map((dayOfWeek, offset) => {
        const dayDate = new Date(cursor);
        dayDate.setUTCDate(cursor.getUTCDate() + offset);
        return { dayOfWeek, date: format(dayDate) };
      })
      .filter(({ date }) => date >= format(start) && date <= format(end));
    weeks.push({
      weekNumber,
      startDate: format(clippedStart),
      endDate: format(clippedEnd),
      weekStartDate: format(cursor),
      weekEndDate: format(weekEnd),
      days,
    });
    weekNumber += 1;
  }
  return weeks;
}

function findDatedPeriod(periods, date, predicate) {
  return periods
    .filter(({ year, term }) =>
      predicate(year) &&
      String(term.start_date) <= date &&
      String(term.end_date) >= date
    )
    .sort((left, right) => Number(right.year.year_number) - Number(left.year.year_number))[0] || null;
}

function selectTermForYear(terms, today) {
  return terms.find((term) => String(term.start_date) <= today && String(term.end_date) >= today) ||
    terms
      .filter((term) => String(term.start_date) > today)
      .sort((left, right) => String(left.start_date).localeCompare(String(right.start_date)))[0] ||
    terms
      .filter((term) => String(term.end_date) < today)
      .sort((left, right) => String(right.end_date).localeCompare(String(left.end_date)))[0] ||
    terms[0] ||
    null;
}

function findManualCurrentPeriod(calendar) {
  const manualYears = calendar.years.filter((year) => year.is_manually_current);
  const manualTerms = calendar.terms.filter((term) => term.is_manually_current);
  if (!manualYears.length && !manualTerms.length) return null;
  const manualPeriod = manualYears.length === 1 && manualTerms.length === 1
    ? calendar.periods.find(
        ({ year, term }) =>
          Number(year.id) === Number(manualYears[0].id) &&
          Number(term.id) === Number(manualTerms[0].id)
      )
    : null;
  if (manualPeriod) return manualPeriod;

  if (manualTerms.length === 1) {
    const period = calendar.periods.find(
      ({ term }) => Number(term.id) === Number(manualTerms[0].id)
    );
    if (period) return period;
  }

  if (manualYears.length === 1 && !manualTerms.length) {
    const year = manualYears[0];
    const term = selectTermForYear(
      calendar.terms.filter((item) => Number(item.academic_year_id) === Number(year.id)),
      getSchoolDate()
    );
    const period = term
      ? calendar.periods.find(
          (item) =>
            Number(item.year.id) === Number(year.id) &&
            Number(item.term.id) === Number(term.id)
        )
      : null;
    if (period) return period;
  }

  const currentYears = calendar.years.filter((year) => year.is_current);
  const currentTerms = calendar.terms.filter((term) => term.is_current);
  const recoverablePeriod = currentYears.length === 1 &&
    currentTerms.length === 1 &&
    manualYears.every((year) => Number(year.id) === Number(currentYears[0].id)) &&
    manualTerms.every((term) => Number(term.id) === Number(currentTerms[0].id))
    ? calendar.periods.find(
        ({ year, term }) =>
          Number(year.id) === Number(currentYears[0].id) &&
          Number(term.id) === Number(currentTerms[0].id)
      )
    : null;
  return recoverablePeriod;
}

function resolveCalendarState(calendar, today) {
  const { years, terms, periods } = calendar;
  const manualCurrentPeriod = findManualCurrentPeriod(calendar);
  const datedCurrentYear = years
    .filter((year) => String(year.start_date) <= today && String(year.end_date) >= today)
    .sort((left, right) => Number(right.year_number) - Number(left.year_number))[0] || null;
  const datedCurrentPeriod = datedCurrentYear
    ? findDatedPeriod(periods, today, (year) => Number(year.id) === Number(datedCurrentYear.id))
    : null;
  const currentPeriod = manualCurrentPeriod || datedCurrentPeriod;
  const currentYear = manualCurrentPeriod?.year || datedCurrentYear;
  const lastPastPeriod = periods
    .filter(({ year, term }) =>
      String(year.start_date) <= today &&
      String(year.end_date) < today &&
      String(term.end_date) < today
    )
    .sort((left, right) =>
      String(right.term.end_date).localeCompare(String(left.term.end_date)) ||
      Number(right.year.year_number) - Number(left.year.year_number)
    )[0] || null;
  const defaultPeriod = currentPeriod || lastPastPeriod || periods
    .filter(({ year, term }) => String(year.start_date) > today || String(term.start_date) > today)
    .sort((left, right) =>
      String(left.term.start_date).localeCompare(String(right.term.start_date)) ||
      Number(left.year.year_number) - Number(right.year.year_number)
    )[0] || null;
  const referencePeriod = currentPeriod || lastPastPeriod;
  const referenceIndex = referencePeriod
    ? periods.findIndex(({ term }) => Number(term.id) === Number(referencePeriod.term.id))
    : -1;
  const nextPeriod = referenceIndex >= 0
    ? periods[referenceIndex + 1] || null
    : periods.find(({ year, term }) =>
        String(year.start_date) > today || String(term.start_date) > today
      ) || null;

  const currentYearId = currentPeriod ? Number(currentPeriod.year.id) : null;
  const currentTermId = currentPeriod ? Number(currentPeriod.term.id) : null;
  const nextYearId = nextPeriod ? Number(nextPeriod.year.id) : null;
  const nextTermId = nextPeriod ? Number(nextPeriod.term.id) : null;
  const plainYears = years.map((year) => {
    // Shallow-copy: get({ plain: true }) can return the live dataValues
    // object, and mutating it would corrupt flagsMatch/sync checks.
    const plain = { ...year.get({ plain: true }) };
    plain.is_current = Number(year.id) === (currentYear ? Number(currentYear.id) : null);
    if (plain.is_current) plain.status = 'OPEN';
    else if (String(year.end_date) < today) plain.status = 'CLOSED';
    plain.terms = (termsByYearFromPeriods(periods, year.id)).map((term) => {
      const termPlain = { ...term.get({ plain: true }) };
      termPlain.is_current = Number(term.id) === currentTermId;
      if (termPlain.is_current) termPlain.status = 'OPEN';
      else if (
        String(term.end_date) < today ||
        String(year.end_date) < today
      ) {
        termPlain.status = 'CLOSED';
      }
      termPlain.weeks = computeTermWeeks(termPlain);
      return termPlain;
    });
    return plain;
  });

  return {
    today,
    academicYears: plainYears,
    currentYear: currentYear
      ? plainYears.find((year) => Number(year.id) === Number(currentYear.id))
      : null,
    currentTerm: currentPeriod
      ? plainYears.find((year) => Number(year.id) === currentYearId)?.terms
          .find((term) => Number(term.id) === currentTermId) || null
      : null,
    nextYearId,
    nextTermId,
    defaultYearId: defaultPeriod ? Number(defaultPeriod.year.id) : null,
    defaultTermId: defaultPeriod ? Number(defaultPeriod.term.id) : null,
    manualOverride: Boolean(manualCurrentPeriod),
    periods: periods.map(({ year, term }) => ({
      yearId: Number(year.id),
      yearNumber: Number(year.year_number),
      yearStartDate: String(year.start_date),
      yearEndDate: String(year.end_date),
      termId: Number(term.id),
      termNumber: Number(term.term_number),
      termStartDate: String(term.start_date),
      termEndDate: String(term.end_date),
    })),
  };
}

function termsByYearFromPeriods(periods, yearId) {
  return periods
    .filter(({ year }) => Number(year.id) === Number(yearId))
    .map(({ term }) => term);
}

function flagsMatch(calendar, currentYear, currentPeriod, today, manualOverride) {
  const currentYearId = currentYear ? Number(currentYear.id) : null;
  const currentTermId = currentPeriod ? Number(currentPeriod.term.id) : null;
  return calendar.years.every((year) => {
    const isCurrent = Number(year.id) === currentYearId;
    return Boolean(year.is_current) === isCurrent &&
      Boolean(year.is_manually_current) === Boolean(manualOverride && isCurrent) &&
      (isCurrent || String(year.end_date) >= today || year.status === 'CLOSED') &&
      (!isCurrent || year.status === 'OPEN');
  }) && calendar.terms.every((term) => {
    const isCurrent = Number(term.id) === currentTermId;
    const academicYear = calendar.years.find(
      (year) => Number(year.id) === Number(term.academic_year_id)
    );
    const isExpired = String(term.end_date) < today || String(academicYear?.end_date) < today;
    return Boolean(term.is_current) === isCurrent &&
      Boolean(term.is_manually_current) === Boolean(manualOverride && isCurrent) &&
      (isCurrent || !isExpired || term.status === 'CLOSED') &&
      (!isCurrent || term.status === 'OPEN');
  });
}

async function closeExpiredPeriods(calendar, today, transaction) {
  await AcademicYear.update(
    { status: 'CLOSED' },
    { where: { end_date: { [Op.lt]: today } }, transaction }
  );
  await Term.update(
    { status: 'CLOSED' },
    {
      where: {
        [Op.or]: [
          { end_date: { [Op.lt]: today } },
          ...(calendar.years
            .filter((year) => String(year.end_date) < today)
            .map((year) => ({ academic_year_id: year.id }))),
        ],
      },
      transaction,
    }
  );
}

async function synchronizeCurrentPeriod(today) {
  await sequelize.transaction(async (transaction) => {
    const calendar = await loadCalendar(transaction, true);
    const manualCurrentPeriod = findManualCurrentPeriod(calendar);
    const datedCurrentYear = calendar.years
      .filter((year) => String(year.start_date) <= today && String(year.end_date) >= today)
      .sort((left, right) => Number(right.year_number) - Number(left.year_number))[0] || null;
    const currentYear = manualCurrentPeriod?.year || datedCurrentYear;
    const currentPeriod = manualCurrentPeriod || findDatedPeriod(
      calendar.periods,
      today,
      (year) => datedCurrentYear && Number(year.id) === Number(datedCurrentYear.id)
    );
    if (flagsMatch(calendar, currentYear, currentPeriod, today, Boolean(manualCurrentPeriod))) return;

    if (manualCurrentPeriod) {
      await AcademicYear.update(
        { is_current: false, is_manually_current: false },
        {
          where: { [Op.or]: [{ is_current: true }, { is_manually_current: true }] },
          transaction,
        }
      );
      await Term.update(
        { is_current: false, is_manually_current: false },
        {
          where: { [Op.or]: [{ is_current: true }, { is_manually_current: true }] },
          transaction,
        }
      );
      await closeExpiredPeriods(calendar, today, transaction);
      await currentYear.update(
        { is_current: true, is_manually_current: true, status: 'OPEN' },
        { transaction }
      );
      await currentPeriod.term.update(
        { is_current: true, is_manually_current: true, status: 'OPEN' },
        { transaction }
      );
      return;
    }

    const previousCurrentYear = calendar.years
      .filter((year) => year.is_current)
      .sort((left, right) => Number(right.year_number) - Number(left.year_number))[0] || null;
    const sourceYear = currentYear
      ? previousCurrentYear
        ? Number(previousCurrentYear.id) !== Number(currentYear.id)
          ? previousCurrentYear
          : null
        : calendar.years.find(
            (year) => Number(year.year_number) === Number(currentYear.year_number) - 1
          )
      : null;

    if (sourceYear && Number(sourceYear.id) !== Number(currentYear.id)) {
      if (Number(sourceYear.year_number) > Number(currentYear.year_number)) {
        throw new AppError(
          'The academic calendar marks a later year current than the dates indicate. Correct the year dates before continuing.',
          409,
          'ACADEMIC_YEAR_DATE_CONFLICT'
        );
      }
      if (Number(currentYear.year_number) !== Number(sourceYear.year_number) + 1) {
        throw new AppError(
          'Academic years must be configured and progressed in sequence before the dated year can start.',
          409,
          'ACADEMIC_YEAR_GAP'
        );
      }
      const progressionTerm = currentPeriod?.term || calendar.terms
        .filter((term) => Number(term.academic_year_id) === Number(currentYear.id))
        .sort((left, right) => Number(left.term_number) - Number(right.term_number))[0];
      if (!progressionTerm) {
        throw new AppError(
          `No term is configured for academic year ${currentYear.name}; learner progression cannot run.`,
          409,
          'ACADEMIC_TERM_NOT_CONFIGURED'
        );
      }
      await progressCohortToNextYear(
        sourceYear.id,
        currentYear.id,
        progressionTerm.id,
        transaction
      );
      await AcademicYear.update(
        { status: 'CLOSED' },
        { where: { id: sourceYear.id }, transaction }
      );
      await Term.update(
        { is_current: false, status: 'CLOSED' },
        { where: { academic_year_id: sourceYear.id }, transaction }
      );
    }

    await AcademicYear.update(
      { is_current: false, is_manually_current: false },
      { where: { is_current: true }, transaction }
    );
    await Term.update(
      { is_current: false, is_manually_current: false },
      { where: { is_current: true }, transaction }
    );
    await AcademicYear.update(
      { status: 'CLOSED' },
      { where: { end_date: { [Op.lt]: today } }, transaction }
    );
    await Term.update(
      { status: 'CLOSED' },
      {
        where: {
          [Op.or]: [
            { end_date: { [Op.lt]: today } },
            ...(calendar.years
              .filter((year) => String(year.end_date) < today)
              .map((year) => ({ academic_year_id: year.id }))),
          ],
        },
        transaction,
      }
    );
    if (currentYear) {
      await AcademicYear.update(
        { is_current: true, is_manually_current: false, status: 'OPEN' },
        { where: { id: currentYear.id }, transaction }
      );
    }
    if (currentPeriod) {
      await currentPeriod.term.update(
        { is_current: true, is_manually_current: false, status: 'OPEN' },
        { transaction }
      );
    }
  });
}

async function getCalendarState({ synchronize = false } = {}) {
  const today = getSchoolDate();
  let calendar = await loadCalendar();
  let state = resolveCalendarState(calendar, today);
  const manualCurrentPeriod = findManualCurrentPeriod(calendar);
  const datedCurrentYear = calendar.years
    .filter((year) => String(year.start_date) <= today && String(year.end_date) >= today)
    .sort((left, right) => Number(right.year_number) - Number(left.year_number))[0] || null;
  const currentYear = manualCurrentPeriod?.year || datedCurrentYear;
  const currentPeriod = manualCurrentPeriod || findDatedPeriod(
    calendar.periods,
    today,
    (year) => datedCurrentYear && Number(year.id) === Number(datedCurrentYear.id)
  );

  if (synchronize && !flagsMatch(
    calendar,
    currentYear,
    currentPeriod,
    today,
    Boolean(manualCurrentPeriod)
  )) {
    await synchronizeCurrentPeriod(today);
    calendar = await loadCalendar();
    state = resolveCalendarState(calendar, today);
  }
  return state;
}

async function setManualCurrentPeriod(yearId, termId) {
  await sequelize.transaction(async (transaction) => {
    const calendar = await loadCalendar(transaction, true);
    const year = calendar.years.find((item) => Number(item.id) === Number(yearId));
    if (!year) throw new AppError('Academic year not found', 404, 'YEAR_NOT_FOUND');
    const term = calendar.terms.find(
      (item) =>
        Number(item.id) === Number(termId) &&
        Number(item.academic_year_id) === Number(year.id)
    );
    if (!term) throw new AppError('Term not found for the selected academic year', 404, 'TERM_NOT_FOUND');

    await AcademicYear.update(
      { is_current: false, is_manually_current: false },
      { where: { [Op.or]: [{ is_current: true }, { is_manually_current: true }] }, transaction }
    );
    await Term.update(
      { is_current: false, is_manually_current: false },
      { where: { [Op.or]: [{ is_current: true }, { is_manually_current: true }] }, transaction }
    );
    await year.update(
      { is_current: true, is_manually_current: true, status: 'OPEN' },
      { transaction }
    );
    await term.update(
      { is_current: true, is_manually_current: true, status: 'OPEN' },
      { transaction }
    );
  });
  return getCalendarState({ synchronize: true });
}

async function setManualCurrentAcademicYear(yearId) {
  const year = await AcademicYear.findByPk(yearId);
  if (!year) throw new AppError('Academic year not found', 404, 'YEAR_NOT_FOUND');
  const terms = await Term.findAll({
    where: { academic_year_id: year.id },
    order: [['term_number', 'ASC']],
  });
  if (!terms.length) {
    throw new AppError(
      'Add at least one term to this academic year before setting it current.',
      409,
      'ACADEMIC_TERM_NOT_CONFIGURED'
    );
  }

  const term = selectTermForYear(terms, getSchoolDate());
  return setManualCurrentPeriod(year.id, term.id);
}

async function useDateBasedActivation() {
  await sequelize.transaction(async (transaction) => {
    const calendar = await loadCalendar(transaction, true);
    const manualCurrentPeriod = findManualCurrentPeriod(calendar);
    if (!manualCurrentPeriod) return;

    const today = getSchoolDate();
    const datedCurrentYear = calendar.years
      .filter((year) => String(year.start_date) <= today && String(year.end_date) >= today)
      .sort((left, right) => Number(right.year_number) - Number(left.year_number))[0] || null;
    const canKeepCurrentForAutomaticProgression = Boolean(
      datedCurrentYear &&
      (
        Number(manualCurrentPeriod.year.year_number) === Number(datedCurrentYear.year_number) ||
        Number(manualCurrentPeriod.year.year_number) === Number(datedCurrentYear.year_number) - 1
      )
    );
    await AcademicYear.update(
      {
        is_manually_current: false,
        ...(!canKeepCurrentForAutomaticProgression ? { is_current: false } : {}),
      },
      { where: { is_manually_current: true }, transaction }
    );
    await Term.update(
      {
        is_manually_current: false,
        ...(!canKeepCurrentForAutomaticProgression ? { is_current: false } : {}),
      },
      { where: { is_manually_current: true }, transaction }
    );
  });
  return getCalendarState({ synchronize: true });
}

module.exports = {
  getCalendarState,
  getSchoolDate,
  setManualCurrentAcademicYear,
  setManualCurrentPeriod,
  useDateBasedActivation,
};
