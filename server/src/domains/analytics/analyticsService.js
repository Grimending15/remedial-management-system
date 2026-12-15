const { Op, fn, col, literal } = require('sequelize');
const {
  Term,
  TimetableSlot,
  TimetableSession,
  LessonStatusRecord,
  RemedialFeeStructure,
  RemedialPayment,
  StudentEnrollment,
  Student,
  Section,
  GradeLevel,
  Stream,
  Subject,
  User,
} = require('../../database/models');

// Shared analytics calculation layer — the single source of truth for metric
// definitions used by both /api/analytics/overview and /api/remedial/dashboard.
//
// Metric definitions (all scoped via req.authScope, see buildScopes):
//  - Enrolled students: DISTINCT students with an enrollment in the period.
//  - Active students: distinct enrolled students whose enrollment_status is
//    ACTIVE or RE_ENROLLED_AFTER_EXIT.
//  - Teacher attendance / lesson delivery rate: (ATTENDED + MAKEUP) / recorded
//    LessonStatusRecord rows (student attendance is not tracked).
//  - Collected fees: SUM(amount_paid_kes) of remedial payments for enrolled
//    students in scope. Expected fees: per-grade fee amount x enrolled
//    students in that grade.
//  - Lessons scheduled: timetable slots in scope. Lessons delivered:
//    outcome records ATTENDED or MAKEUP; missed: MISSED.

function parseId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function parseDate(value) {
  const s = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

// Intersect a requested filter id with the caller's allowed ids. A null
// allowed list (or empty list) means unrestricted; a requested id outside
// the allowed set collapses to -1 (matches nothing) rather than widening.
function scopedId(allowedIds, requestedId) {
  if (!requestedId) return null;
  if (allowedIds && allowedIds.length && !allowedIds.map(Number).includes(requestedId)) return -1;
  return requestedId;
}

function weekIndexForDate(termStartIso, dateIso) {
  const parse = (iso) => new Date(`${iso}T00:00:00.000Z`);
  const start = parse(termStartIso);
  const date = parse(dateIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(date.getTime()) || date < start) return null;
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  return Math.floor((date - firstSunday) / (7 * 24 * 60 * 60 * 1000)) + 1;
}

const PAYMENT_METHODS = new Set(['MPESA', 'BANK', 'CASH']);
const LESSON_STATUSES = new Set(['ATTENDED', 'MISSED', 'MAKEUP']);

function buildScopes(req, filters) {
  const scope = req.authScope || {};
  const isPanelHead = req.user.activeRole === 'panel_head';
  const isClassTeacher = req.user.activeRole === 'class_teacher';
  const { academicYearId, termId, sectionId, gradeLevelId, streamId, subjectId, dateFrom, dateTo } = filters;

  const enrollmentWhere = { academic_year_id: academicYearId, term_id: termId };
  const feeWhere = { academic_year_id: academicYearId, term_id: termId };
  const slotWhere = { academic_year_id: academicYearId, term_id: termId };
  const statusRecordWhere = {};
  const paymentWhere = { academic_year_id: academicYearId, term_id: termId };
  if (dateFrom || dateTo) {
    const range = {};
    if (dateFrom) range[Op.gte] = dateFrom;
    if (dateTo) range[Op.lte] = dateTo;
    statusRecordWhere.scheduled_date = range;
    paymentWhere.paid_at = range;
  }
  if (filters.paymentMethod && PAYMENT_METHODS.has(filters.paymentMethod)) {
    paymentWhere.payment_method = filters.paymentMethod;
  }
  if (filters.lessonStatus && LESSON_STATUSES.has(filters.lessonStatus)) {
    statusRecordWhere.status = filters.lessonStatus;
  }

  const reqSection = scopedId(scope.sectionIds, sectionId);
  const reqGrade = scopedId(scope.gradeLevelIds, gradeLevelId);
  const reqStream = scopedId(scope.streamIds, streamId);
  const reqSubject = scopedId(scope.subjectIds, subjectId);

  if (sectionId) {
    const v = scope.isUnrestricted || !scope.sectionIds?.length ? sectionId : reqSection;
    slotWhere.section_id = v;
    feeWhere.section_id = v;
    enrollmentWhere.section_id = v;
  }
  if (gradeLevelId) {
    slotWhere.grade_level_id = reqGrade;
    if (!isClassTeacher) enrollmentWhere.grade_level_id = reqGrade;
    feeWhere.grade_level_id = reqGrade;
  }
  if (subjectId) slotWhere.subject_id = reqSubject;
  if (streamId) {
    slotWhere.stream_id = reqStream;
    enrollmentWhere.stream_id = reqStream;
  }

  if (scope && !scope.isUnrestricted) {
    if (Array.isArray(scope.studentIds)) {
      const sIds = scope.studentIds.length ? scope.studentIds : [-1];
      enrollmentWhere.student_id = { [Op.in]: sIds };
    } else {
      if (scope.sectionIds?.length && !sectionId && !isClassTeacher) {
        slotWhere.section_id = { [Op.in]: scope.sectionIds };
        feeWhere.section_id = { [Op.in]: scope.sectionIds };
        enrollmentWhere.section_id = { [Op.in]: scope.sectionIds };
      }
      if (scope.gradeLevelIds?.length) {
        if (!isClassTeacher) {
          slotWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
          enrollmentWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
        }
        feeWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
      }
      if (scope.subjectIds?.length) slotWhere.subject_id = { [Op.in]: scope.subjectIds };
      if (scope.streamIds?.length) {
        slotWhere.stream_id = { [Op.in]: scope.streamIds };
        enrollmentWhere.stream_id = { [Op.in]: scope.streamIds };
      }
      if (req.user.activeRole === 'teacher') slotWhere.teacher_id = req.user.id;
    }
  }

  // Optional teacher filter: teachers can only ever narrow to themselves.
  if (filters.teacherId) {
    if (req.user.activeRole === 'teacher') {
      slotWhere.teacher_id = Number(filters.teacherId) === Number(req.user.id) ? req.user.id : -1;
    } else {
      slotWhere.teacher_id = filters.teacherId;
    }
  }

  if (isPanelHead) {
    let scopes = (scope.panelHeadScopes || []).filter(
      ({ sectionId: s }) => !scope.selectedSectionId || Number(scope.selectedSectionId) === Number(s)
    );
    if (sectionId) scopes = scopes.filter(({ sectionId: s }) => Number(s) === Number(sectionId));
    if (subjectId) scopes = scopes.filter(({ subjectId: sub }) => Number(sub) === Number(subjectId));
    slotWhere[Op.or] = scopes.length
      ? scopes.map(({ sectionId: s, subjectId: sub }) => ({ section_id: s, subject_id: sub }))
      : [{ section_id: -1, subject_id: -1 }];
  }

  const statusSlotWhere = {
    academic_year_id: academicYearId,
    term_id: termId,
  };
  if (slotWhere.section_id !== undefined) statusSlotWhere.section_id = slotWhere.section_id;
  if (slotWhere.grade_level_id !== undefined) statusSlotWhere.grade_level_id = slotWhere.grade_level_id;
  if (slotWhere.stream_id !== undefined) statusSlotWhere.stream_id = slotWhere.stream_id;
  if (slotWhere.subject_id !== undefined) statusSlotWhere.subject_id = slotWhere.subject_id;
  if (slotWhere.teacher_id) statusSlotWhere.teacher_id = slotWhere.teacher_id;
  if (isPanelHead && slotWhere[Op.or]) statusSlotWhere[Op.or] = slotWhere[Op.or];

  return { enrollmentWhere, feeWhere, slotWhere, statusRecordWhere, paymentWhere, statusSlotWhere };
}

async function previousTermOf(academicYearId, termId) {
  const earlier = await Term.findOne({
    where: { academic_year_id: academicYearId, id: { [Op.lt]: termId } },
    order: [['id', 'DESC']],
    attributes: ['id', 'academic_year_id', 'name'],
    raw: true,
  });
  if (earlier) return earlier;
  const currentYear = await Term.findByPk(termId, { attributes: ['academic_year_id'], raw: true });
  if (!currentYear) return null;
  const prevYearTerm = await Term.findOne({
    where: { academic_year_id: { [Op.lt]: currentYear.academic_year_id } },
    order: [['academic_year_id', 'DESC'], ['id', 'DESC']],
    attributes: ['id', 'academic_year_id', 'name'],
    raw: true,
  });
  return prevYearTerm || null;
}

function lessonSlotInclude(scopes) {
  return [{
    model: TimetableSlot,
    as: 'lesson',
    attributes: [],
    where: scopes.statusSlotWhere,
    required: true,
  }];
}

async function teacherAttendanceTotals(scopes, canViewAttendance) {
  if (!canViewAttendance) return { total: 0, delivered: 0, missed: 0, rate: null };
  const row = await LessonStatusRecord.findOne({
    where: scopes.statusRecordWhere,
    include: lessonSlotInclude(scopes),
    attributes: [
      [fn('COUNT', literal('*')), 'total'],
      [fn('SUM', literal("CASE WHEN `lesson_status_records`.`status` IN ('ATTENDED', 'MAKEUP') THEN 1 ELSE 0 END")), 'delivered'],
      [fn('SUM', literal("CASE WHEN `lesson_status_records`.`status` = 'MISSED' THEN 1 ELSE 0 END")), 'missed'],
    ],
    raw: true,
  });
  const total = Number(row?.total) || 0;
  const delivered = Number(row?.delivered) || 0;
  const missed = Number(row?.missed) || 0;
  return { total, delivered, missed, rate: total ? Math.round((delivered / total) * 1000) / 10 : null };
}

async function studentCount(scopes, canViewLearnerData, role) {
  if (!canViewLearnerData && role !== 'parent') return 0;
  return StudentEnrollment.count({
    where: scopes.enrollmentWhere,
    distinct: true,
    col: 'student_id',
  });
}

async function activeStudentCount(scopes, canViewLearnerData, role) {
  if (!canViewLearnerData && role !== 'parent') return 0;
  return StudentEnrollment.count({
    where: { ...scopes.enrollmentWhere, enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] } },
    distinct: true,
    col: 'student_id',
  });
}

async function feeMap(scopes, canViewFees) {
  if (!canViewFees) return new Map();
  const fees = await RemedialFeeStructure.findAll({
    where: scopes.feeWhere,
    attributes: ['grade_level_id', 'amount_kes'],
    raw: true,
  });
  const map = new Map();
  fees.forEach((f) => map.set(Number(f.grade_level_id), Number(f.amount_kes) || 0));
  return map;
}

async function enrolledStudentIds(scopes) {
  const enrolled = await StudentEnrollment.findAll({
    where: scopes.enrollmentWhere,
    attributes: ['student_id'],
    raw: true,
  });
  return [...new Set(enrolled.map((e) => e.student_id))];
}

async function expectedKes(scopes, fees, canViewFees) {
  if (!canViewFees) return 0;
  const rows = await StudentEnrollment.findAll({
    where: scopes.enrollmentWhere,
    attributes: [[col('grade_level_id'), 'gradeLevelId'], [fn('COUNT', literal('*')), 'students']],
    group: ['grade_level_id'],
    raw: true,
  });
  return rows.reduce((sum, r) => sum + (fees.get(Number(r.gradeLevelId)) || 0) * (Number(r.students) || 0), 0);
}

async function collectedKes(scopes, canViewFees) {
  if (!canViewFees) return 0;
  const ids = await enrolledStudentIds(scopes);
  const sum = await RemedialPayment.sum('amount_paid_kes', {
    where: { ...scopes.paymentWhere, student_id: { [Op.in]: ids.length ? ids : [-1] } },
  });
  return Number(sum) || 0;
}

// Student attendance is not currently recorded; at-risk student attendance
// metrics are intentionally omitted.

// ---- Detailed datasets -------------------------------------------------

async function enrollmentAnalytics(scopes, academicYearId, canView) {
  const empty = { bySection: [], byGrade: [], byStream: [], byTerm: [], byStatus: [], byGender: [], progression: [] };
  if (!canView) return empty;
  const termWhere = { academic_year_id: academicYearId };
  const yearEnrollmentWhere = { ...scopes.enrollmentWhere, ...termWhere };
  delete yearEnrollmentWhere.term_id;
  const [sectionRows, gradeRows, streamRows, statusRows, termRows] = await Promise.all([
    StudentEnrollment.findAll({
      where: scopes.enrollmentWhere,
      attributes: [[col('section_id'), 'key'], [fn('COUNT', fn('DISTINCT', col('student_id'))), 'students']],
      group: ['section_id'],
      raw: true,
    }),
    StudentEnrollment.findAll({
      where: scopes.enrollmentWhere,
      attributes: [[col('grade_level_id'), 'key'], [fn('COUNT', fn('DISTINCT', col('student_id'))), 'students']],
      group: ['grade_level_id'],
      raw: true,
    }),
    StudentEnrollment.findAll({
      where: scopes.enrollmentWhere,
      attributes: [[col('stream_id'), 'key'], [fn('COUNT', fn('DISTINCT', col('student_id'))), 'students']],
      group: ['stream_id'],
      raw: true,
    }),
    StudentEnrollment.findAll({
      where: scopes.enrollmentWhere,
      attributes: [[col('enrollment_status'), 'key'], [fn('COUNT', fn('DISTINCT', col('student_id'))), 'students']],
      group: ['enrollment_status'],
      raw: true,
    }),
    // Enrollments per term across the academic year (scope filters minus term).
    StudentEnrollment.findAll({
      where: yearEnrollmentWhere,
      attributes: [[col('term_id'), 'key'], [fn('COUNT', fn('DISTINCT', col('student_id'))), 'students']],
      group: ['term_id'],
      raw: true,
    }),
  ]);
  const idsOf = (rows) => [...new Set(rows.map((r) => Number(r.key)).filter((id) => id > 0))];
  const [sections, grades, streams, terms, genderRows] = await Promise.all([
    Section.findAll({ where: { id: { [Op.in]: idsOf(sectionRows).length ? idsOf(sectionRows) : [-1] } }, attributes: ['id', 'name'], raw: true }),
    GradeLevel.findAll({ where: { id: { [Op.in]: idsOf(gradeRows).length ? idsOf(gradeRows) : [-1] } }, attributes: ['id', 'name', 'section_id'], raw: true }),
    Stream.findAll({ where: { id: { [Op.in]: idsOf(streamRows).length ? idsOf(streamRows) : [-1] } }, attributes: ['id', 'name', 'code', 'grade_level_id'], raw: true }),
    Term.findAll({ where: { id: { [Op.in]: idsOf(termRows).length ? idsOf(termRows) : [-1] } }, attributes: ['id', 'name'], raw: true }),
    StudentEnrollment.findAll({
      where: scopes.enrollmentWhere,
      include: [{ model: Student, as: 'student', attributes: [], required: true }],
      attributes: [[col('student.gender'), 'key'], [fn('COUNT', fn('DISTINCT', col('student_id'))), 'students']],
      group: ['student.gender'],
      raw: true,
    }),
  ]);
  const byId = (rows) => new Map(rows.map((r) => [Number(r.id), r]));
  const sectionsById = byId(sections);
  const gradesById = byId(grades);
  const streamsById = byId(streams);
  const termsById = byId(terms);
  const toRows = (rows, nameFn) => rows
    .map((r) => ({ ...nameFn(r), students: Number(r.students) || 0 }))
    .sort((a, b) => (b.students || 0) - (a.students || 0));
  return {
    bySection: toRows(sectionRows, (r) => ({ sectionId: Number(r.key), name: sectionsById.get(Number(r.key))?.name || 'Section' })),
    byGrade: toRows(gradeRows, (r) => ({
      gradeLevelId: Number(r.key),
      name: gradesById.get(Number(r.key))?.name || 'Class',
      sectionId: Number(gradesById.get(Number(r.key))?.section_id || 0),
    })),
    byStream: toRows(streamRows, (r) => {
      const s = streamsById.get(Number(r.key));
      return {
        streamId: Number(r.key),
        name: s ? (s.code || s.name) : 'Stream',
        className: gradesById.get(Number(s?.grade_level_id))?.name || '',
      };
    }),
    byTerm: toRows(termRows, (r) => ({ termId: Number(r.key), name: termsById.get(Number(r.key))?.name || 'Term' }))
      .sort((a, b) => a.termId - b.termId),
    byStatus: toRows(statusRows, (r) => ({ status: String(r.key) })),
    byGender: toRows(genderRows, (r) => ({ gender: String(r.key) })),
    progression: toRows(statusRows, (r) => ({ status: String(r.key) })),
  };
}

async function teacherAttendanceExtras(scopes, canViewAttendance, termRow, weekCount, todayIso) {
  const empty = { bySection: [], byWeekday: [], byMonth: [], heatmap: { days: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], weeks: [], currentWeek: null } };
  if (!canViewAttendance) return empty;
  const totals = [
    [fn('COUNT', literal('*')), 'total'],
    [fn('SUM', literal("CASE WHEN `lesson_status_records`.`status` IN ('ATTENDED', 'MAKEUP') THEN 1 ELSE 0 END")), 'delivered'],
  ];
  const withSlot = (attrs, group, extra = {}) => LessonStatusRecord.findAll({
    where: scopes.statusRecordWhere,
    include: lessonSlotInclude(scopes),
    attributes: attrs,
    group,
    raw: true,
    ...extra,
  });
  const [sectionRows, weekdayRows, monthRows, dateRows] = await Promise.all([
    withSlot([...totals, [col('lesson.section_id'), 'sectionId']], ['lesson.section_id']),
    withSlot([...totals, [fn('DAYOFWEEK', col('scheduled_date')), 'weekday']], [fn('DAYOFWEEK', col('scheduled_date'))]),
    withSlot([...totals, [fn('DATE_FORMAT', col('scheduled_date'), literal("'%Y-%m'")), 'month']], [fn('DATE_FORMAT', col('scheduled_date'), literal("'%Y-%m'"))]),
    withSlot([...totals, [col('scheduled_date'), 'date']], ['lesson_status_records.scheduled_date']),
  ]);

  const sectionIds = [...new Set(sectionRows.map((r) => Number(r.sectionId)).filter(Boolean))];
  const sections = sectionIds.length
    ? await Section.findAll({
        where: { id: { [Op.in]: sectionIds } },
        attributes: ['id', 'name'],
        raw: true,
      })
    : [];
  const sectionsById = new Map(sections.map((s) => [Number(s.id), s]));
  const bySection = sectionRows.map((r) => {
    const total = Number(r.total) || 0;
    const delivered = Number(r.delivered) || 0;
    return {
      sectionId: Number(r.sectionId),
      name: sectionsById.get(Number(r.sectionId))?.name || 'Section',
      total,
      delivered,
      rate: total ? Math.round((delivered / total) * 1000) / 10 : 0,
    };
  }).sort((a, b) => b.rate - a.rate);

  const DAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const byWeekday = weekdayRows.map((r) => {
    const total = Number(r.total) || 0;
    const delivered = Number(r.delivered) || 0;
    return {
      day: DAY_LABELS[(Number(r.weekday) || 1) - 1],
      total,
      delivered,
      rate: total ? Math.round((delivered / total) * 1000) / 10 : 0,
    };
  });
  const order = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
  byWeekday.sort((a, b) => order.indexOf(a.day) - order.indexOf(b.day));

  const byMonth = monthRows.map((r) => {
    const total = Number(r.total) || 0;
    const delivered = Number(r.delivered) || 0;
    return { month: String(r.month), total, delivered, rate: total ? Math.round((delivered / total) * 1000) / 10 : 0 };
  }).sort((a, b) => a.month.localeCompare(b.month));

  const heatmapWeeks = [];
  if (termRow?.start_date && weekCount) {
    const agg = Array.from({ length: weekCount }, () => Array.from({ length: 7 }, () => ({ total: 0, delivered: 0 })));
    dateRows.forEach((r) => {
      const iso = String(r.date).slice(0, 10);
      const idx = weekIndexForDate(String(termRow.start_date).slice(0, 10), iso);
      if (!idx || idx > weekCount) return;
      const dow = new Date(`${iso}T00:00:00.000Z`).getUTCDay();
      agg[idx - 1][dow].total += Number(r.total) || 0;
      agg[idx - 1][dow].delivered += Number(r.delivered) || 0;
    });
    agg.forEach((weekCells, wi) => {
      heatmapWeeks.push({
        week: wi + 1,
        label: `Week ${wi + 1}`,
        cells: weekCells.map((c) => (c.total ? Math.round((c.delivered / c.total) * 1000) / 10 : null)),
      });
    });
  }

  // The heatmap is presented for the current term week only.
  let currentWeek = null;
  if (termRow?.start_date && weekCount) {
    const startIso = String(termRow.start_date).slice(0, 10);
    const today = todayIso ? String(todayIso).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const idx = weekIndexForDate(startIso, today);
    currentWeek = idx == null ? (today < startIso ? 1 : weekCount) : Math.min(idx, weekCount);
  }

  return {
    bySection,
    byWeekday,
    byMonth,
    heatmap: { days: DAY_LABELS, weeks: heatmapWeeks, currentWeek },
  };
}

async function financeExtras(scopes, canViewFees, academicYearId) {
  const empty = { byMethod: [], byTerm: [], outstanding: { expectedKes: 0, collectedKes: 0, outstandingKes: 0 } };
  if (!canViewFees) return empty;
  const ids = await enrolledStudentIds(scopes);
  const scopedPaymentWhere = { ...scopes.paymentWhere, student_id: { [Op.in]: ids.length ? ids : [-1] } };
  const termGroupedWhere = { ...scopedPaymentWhere };
  delete termGroupedWhere.term_id;

  const [methodRows, terms, termPaymentRows] = await Promise.all([
    RemedialPayment.findAll({
      where: scopedPaymentWhere,
      attributes: [[col('payment_method'), 'method'], [fn('COUNT', literal('*')), 'payments'], [fn('SUM', col('amount_paid_kes')), 'collected']],
      group: ['payment_method'],
      raw: true,
    }),
    Term.findAll({
      where: { academic_year_id: academicYearId },
      order: [['id', 'ASC']],
      attributes: ['id', 'name'],
      raw: true,
    }),
    RemedialPayment.findAll({
      where: termGroupedWhere,
      attributes: [
        [col('term_id'), 'termId'],
        [fn('COUNT', literal('*')), 'payments'],
        [fn('SUM', col('amount_paid_kes')), 'collected'],
      ],
      group: ['term_id'],
      raw: true,
    }),
  ]);

  const byTermMap = new Map(
    termPaymentRows.map((r) => [Number(r.termId), { payments: Number(r.payments) || 0, collectedKes: Number(r.collected) || 0 }])
  );
  const byTerm = terms.map((term) => {
    const entry = byTermMap.get(Number(term.id)) || { payments: 0, collectedKes: 0 };
    return { termId: term.id, name: term.name, payments: entry.payments, collectedKes: entry.collectedKes };
  });

  return {
    byMethod: methodRows.map((r) => ({
      method: String(r.method),
      payments: Number(r.payments) || 0,
      collectedKes: Number(r.collected) || 0,
    })),
    byTerm,
    outstanding: { expectedKes: 0, collectedKes: 0, outstandingKes: 0 },
  };
}

async function lessonAnalytics(scopes, canViewAttendance) {
  const empty = {
    scheduledSlots: 0,
    scheduledSessions: 0,
    delivered: 0,
    missed: 0,
    recordedOutcomes: 0,
    deliveryRate: null,
    teacherDelivery: [],
  };
  if (!canViewAttendance) return empty;
  const sessionWhere = {
    academic_year_id: scopes.slotWhere.academic_year_id,
    term_id: scopes.slotWhere.term_id,
  };
  if (scopes.slotWhere.section_id !== undefined) sessionWhere.section_id = scopes.slotWhere.section_id;
  if (scopes.slotWhere.grade_level_id !== undefined) sessionWhere.grade_level_id = scopes.slotWhere.grade_level_id;
  // Class sessions have stream_id null — never filter sessions by stream.

  const [scheduledSlots, scheduledSessions, outcomeRows, slotRows] = await Promise.all([
    TimetableSlot.count({ where: scopes.slotWhere }),
    TimetableSession.count({ where: sessionWhere }),
    LessonStatusRecord.findAll({
      where: scopes.statusRecordWhere,
      include: [{ model: TimetableSlot, as: 'lesson', attributes: ['teacher_id'], where: scopes.statusSlotWhere, required: true }],
      attributes: [[col('status'), 'status'], [col('lesson.teacher_id'), 'teacherId'], [fn('COUNT', literal('*')), 'total']],
      group: ['lesson_status_records.status', 'lesson.teacher_id'],
      raw: true,
    }),
    TimetableSlot.findAll({
      where: scopes.slotWhere,
      attributes: [[col('teacher_id'), 'teacherId'], [fn('COUNT', literal('*')), 'slots']],
      group: ['teacher_id'],
      raw: true,
    }),
  ]);

  let delivered = 0;
  let missed = 0;
  const perTeacher = new Map();
  outcomeRows.forEach((r) => {
    const total = Number(r.total) || 0;
    const isDelivered = r.status === 'ATTENDED' || r.status === 'MAKEUP';
    if (isDelivered) delivered += total; else missed += total;
    const teacherId = Number(r.teacherId) || 0;
    if (!teacherId) return;
    const e = perTeacher.get(teacherId) || { teacherId, delivered: 0, missed: 0 };
    if (isDelivered) e.delivered += total; else e.missed += total;
    perTeacher.set(teacherId, e);
  });
  const recordedOutcomes = delivered + missed;
  const slotsByTeacher = new Map(slotRows.map((r) => [Number(r.teacherId), Number(r.slots) || 0]));
  const teacherIds = [...new Set([...slotsByTeacher.keys(), ...perTeacher.keys()])].filter((id) => id > 0);
  const teachers = teacherIds.length
    ? await User.findAll({ where: { id: { [Op.in]: teacherIds } }, attributes: ['id', 'full_name'], raw: true })
    : [];
  const teachersById = new Map(teachers.map((t) => [Number(t.id), t]));
  const teacherDelivery = teacherIds.map((id) => {
    const e = perTeacher.get(id) || { delivered: 0, missed: 0 };
    const recorded = e.delivered + e.missed;
    return {
      teacherId: id,
      name: teachersById.get(id)?.full_name || 'Teacher',
      slots: slotsByTeacher.get(id) || 0,
      delivered: e.delivered,
      missed: e.missed,
      deliveryRate: recorded ? Math.round((e.delivered / recorded) * 1000) / 10 : null,
    };
  }).sort((a, b) => b.slots - a.slots);

  return {
    scheduledSlots,
    scheduledSessions,
    delivered,
    missed,
    recordedOutcomes,
    deliveryRate: recordedOutcomes ? Math.round((delivered / recordedOutcomes) * 1000) / 10 : null,
    teacherDelivery,
  };
}

module.exports = {
  parseId,
  parseDate,
  scopedId,
  weekIndexForDate,
  buildScopes,
  previousTermOf,
  lessonSlotInclude,
  teacherAttendanceTotals,
  studentCount,
  activeStudentCount,
  feeMap,
  enrolledStudentIds,
  expectedKes,
  collectedKes,
  enrollmentAnalytics,
  teacherAttendanceExtras,
  financeExtras,
  lessonAnalytics,
};
