const { Op, fn, col, literal } = require('sequelize');
const {
  Term,
  TimetableSlot,
  LessonAttendance,
  RemedialFeeStructure,
  RemedialPayment,
  StudentEnrollment,
  Section,
  GradeLevel,
  Stream,
  Subject,
  User,
} = require('../../database/models');

// Analytics aggregation endpoint: SQL-grouped metrics scoped to the caller's
// role (req.authScope, same scoping as the remedial dashboard). Optional
// filters (academicYearId, termId, sectionId, gradeLevelId, streamId,
// subjectId, dateFrom, dateTo) can only narrow the caller's scope.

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

function buildScopes(req, filters) {
  const scope = req.authScope || {};
  const isPanelHead = req.user.activeRole === 'panel_head';
  const isClassTeacher = req.user.activeRole === 'class_teacher';
  const { academicYearId, termId, sectionId, gradeLevelId, streamId, subjectId, dateFrom, dateTo } = filters;

  const enrollmentWhere = { academic_year_id: academicYearId, term_id: termId };
  const feeWhere = { academic_year_id: academicYearId, term_id: termId };
  const slotWhere = { academic_year_id: academicYearId, term_id: termId };
  const attendanceWhere = { academic_year_id: academicYearId, term_id: termId };
  const paymentWhere = { academic_year_id: academicYearId, term_id: termId };
  if (dateFrom || dateTo) {
    const range = {};
    if (dateFrom) range[Op.gte] = dateFrom;
    if (dateTo) range[Op.lte] = dateTo;
    attendanceWhere.attendance_date = range;
    paymentWhere.paid_at = range;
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

  // Attendance rows are narrowed through their timetable slot (same pattern
  // as the dashboard) so subject/teacher/stream scopes apply to attendance.
  const attendanceSlotWhere = {};
  if (slotWhere.section_id !== undefined) attendanceSlotWhere.section_id = slotWhere.section_id;
  if (slotWhere.grade_level_id !== undefined) attendanceSlotWhere.grade_level_id = slotWhere.grade_level_id;
  if (slotWhere.stream_id !== undefined) attendanceSlotWhere.stream_id = slotWhere.stream_id;
  if (slotWhere.subject_id !== undefined) attendanceSlotWhere.subject_id = slotWhere.subject_id;
  if (slotWhere.teacher_id) attendanceSlotWhere.teacher_id = slotWhere.teacher_id;
  if (isPanelHead && slotWhere[Op.or]) attendanceSlotWhere[Op.or] = slotWhere[Op.or];

  return { enrollmentWhere, feeWhere, slotWhere, attendanceWhere, paymentWhere, attendanceSlotWhere };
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

async function getOverview(req, res, next) {
  try {
    const tc = req.temporalContext || {};
    const filters = {
      academicYearId: parseId(req.query.academicYearId) || tc.academicYearId || null,
      termId: parseId(req.query.termId) || tc.termId || null,
      sectionId: parseId(req.query.sectionId) || tc.sectionId || null,
      gradeLevelId: parseId(req.query.gradeLevelId),
      streamId: parseId(req.query.streamId),
      subjectId: parseId(req.query.subjectId),
      dateFrom: parseDate(req.query.dateFrom),
      dateTo: parseDate(req.query.dateTo),
    };
    if (!filters.academicYearId || !filters.termId) {
      return res.json({ success: true, data: { filters, kpis: {}, distribution: {}, comparative: {}, trend: { weeks: [] }, spotlight: {}, breakdown: { byStream: [] } } });
    }

    const perms = req.resolvedPermissions || [];
    const isPanelHead = req.user.activeRole === 'panel_head';
    const canViewLearnerData = !isPanelHead && perms.includes('learners.view');
    // Remedial clerks see payments analytics only, even if their role ever
    // gains an attendance permission.
    const canViewAttendance = req.user.activeRole !== 'remedial_clerk' && perms.includes('attendance.view');
    const canViewFees = req.user.activeRole === 'superadmin' || perms.includes('fees.view');

    const mk = (yearId, termId) => buildScopes(req, { ...filters, academicYearId: yearId, termId });
    const cur = mk(filters.academicYearId, filters.termId);
    const prevTerm = await previousTermOf(filters.academicYearId, filters.termId);
    const prev = prevTerm ? mk(prevTerm.academic_year_id, prevTerm.id) : null;

    const slotInclude = (scopes) => (Object.keys(scopes.attendanceSlotWhere).length
      ? [{ model: TimetableSlot, as: 'timetableSlot', attributes: [], where: scopes.attendanceSlotWhere, required: true }]
      : []);

    async function attendanceTotals(scopes) {
      if (!canViewAttendance) return { total: 0, present: 0, rate: null };
      const row = await LessonAttendance.findOne({
        where: scopes.attendanceWhere,
        include: slotInclude(scopes),
        attributes: [
          [fn('COUNT', literal('*')), 'total'],
          [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
        ],
        raw: true,
      });
      const total = Number(row?.total) || 0;
      const present = Number(row?.present) || 0;
      return { total, present, rate: total ? Math.round((present / total) * 1000) / 10 : null };
    }

    async function studentCount(scopes) {
      if (!canViewLearnerData && req.user.activeRole !== 'parent') return 0;
      return StudentEnrollment.count({
        where: scopes.enrollmentWhere,
        distinct: true,
        col: 'student_id',
      });
    }

    async function feeMap(scopes) {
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

    async function expectedKes(scopes, fees) {
      if (!canViewFees) return 0;
      const rows = await StudentEnrollment.findAll({
        where: scopes.enrollmentWhere,
        attributes: [[col('grade_level_id'), 'gradeLevelId'], [fn('COUNT', literal('*')), 'students']],
        group: ['grade_level_id'],
        raw: true,
      });
      return rows.reduce((sum, r) => sum + (fees.get(Number(r.gradeLevelId)) || 0) * (Number(r.students) || 0), 0);
    }

    async function collectedKes(scopes) {
      if (!canViewFees) return 0;
      const enrolled = await StudentEnrollment.findAll({
        where: scopes.enrollmentWhere,
        attributes: ['student_id'],
        raw: true,
      });
      const ids = [...new Set(enrolled.map((e) => e.student_id))];
      const sum = await RemedialPayment.sum('amount_paid_kes', {
        where: { ...scopes.paymentWhere, student_id: { [Op.in]: ids.length ? ids : [-1] } },
      });
      return Number(sum) || 0;
    }

    async function atRisk(scopes) {
      if (!canViewAttendance) return { rate: null, flagged: 0, assessed: 0 };
      const rows = await LessonAttendance.findAll({
        where: scopes.attendanceWhere,
        include: slotInclude(scopes),
        attributes: [
          [col('student_id'), 'studentId'],
          [fn('COUNT', literal('*')), 'total'],
          [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
        ],
        group: ['lesson_attendance.student_id'],
        raw: true,
      });
      let assessed = 0;
      let flagged = 0;
      rows.forEach((r) => {
        const total = Number(r.total) || 0;
        if (total < 5) return;
        assessed += 1;
        if ((Number(r.present) || 0) / total < 0.5) flagged += 1;
      });
      return { rate: assessed ? Math.round((flagged / assessed) * 1000) / 10 : null, flagged, assessed };
    }

    const [curStudents, prevStudents, curAtt, prevAtt, curFees, prevFees, curRisk, prevRisk] = await Promise.all([
      studentCount(cur), prev ? studentCount(prev) : Promise.resolve(null),
      attendanceTotals(cur), prev ? attendanceTotals(prev) : Promise.resolve(null),
      feeMap(cur), prev ? feeMap(prev) : Promise.resolve(null),
      atRisk(cur), prev ? atRisk(prev) : Promise.resolve(null),
    ]);
    const [curExpected, prevExpected, curCollected, prevCollected] = canViewFees
      ? await Promise.all([
        expectedKes(cur, curFees), prev ? expectedKes(prev, prevFees) : Promise.resolve(null),
        collectedKes(cur), prev ? collectedKes(prev) : Promise.resolve(null),
      ])
      : [0, null, 0, null];

    const deltaOf = (value, previous, unit) => {
      if (value == null || previous == null) return { value: value ?? null, previous: previous ?? null, delta: null, unit };
      const delta = Math.round((Number(value) - Number(previous)) * 10) / 10;
      return { value, previous, delta, unit };
    };
    const collectionRate = curExpected ? Math.round((curCollected / curExpected) * 1000) / 10 : null;
    const prevCollectionRate = prev && prevExpected ? Math.round((prevCollected / prevExpected) * 1000) / 10 : null;

    const kpis = {
      students: deltaOf(curStudents, prevStudents, 'count'),
      attendanceRate: deltaOf(curAtt.rate, prevAtt?.rate, 'pp'),
      lessonsRecorded: { value: curAtt.total, previous: prevAtt?.total ?? null, delta: prevAtt ? curAtt.total - prevAtt.total : null, unit: 'count' },
      collectedKes: deltaOf(canViewFees ? curCollected : null, canViewFees ? prevCollected : null, 'kes'),
      collectionRate: deltaOf(collectionRate, prevCollectionRate, 'pp'),
      atRiskRate: deltaOf(curRisk.rate, prevRisk?.rate, 'pp'),
    };

    // ---- Distribution: attendance status + payment tiers
    let attendanceStatus = [];
    if (canViewAttendance) {
      const rows = await LessonAttendance.findAll({
        where: cur.attendanceWhere,
        include: slotInclude(cur),
        attributes: [[col('status'), 'status'], [fn('COUNT', literal('*')), 'total']],
        group: ['lesson_attendance.status'],
        raw: true,
      });
      const totalAll = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
      attendanceStatus = rows.map((r) => ({
        label: r.status,
        value: Number(r.total) || 0,
        percentage: totalAll ? Math.round(((Number(r.total) || 0) / totalAll) * 1000) / 10 : 0,
      }));
    }

    let paymentTiers = [];
    if (canViewFees) {
      const [enrollments, paidRows] = await Promise.all([
        StudentEnrollment.findAll({ where: cur.enrollmentWhere, attributes: ['student_id', 'grade_level_id'], raw: true }),
        RemedialPayment.findAll({
          where: cur.paymentWhere,
          attributes: [[col('student_id'), 'studentId'], [fn('SUM', col('amount_paid_kes')), 'paid']],
          group: ['student_id'],
          raw: true,
        }),
      ]);
      const paidByStudent = new Map(paidRows.map((r) => [Number(r.studentId), Number(r.paid) || 0]));
      const tiers = { 'Paid in full': 0, Partial: 0, Unpaid: 0 };
      const seen = new Set();
      enrollments.forEach((e) => {
        if (seen.has(e.student_id)) return;
        seen.add(e.student_id);
        const fee = curFees.get(Number(e.grade_level_id)) || 0;
        const paid = paidByStudent.get(Number(e.student_id)) || 0;
        if (paid <= 0) tiers.Unpaid += 1;
        else if (fee > 0 && paid >= fee) tiers['Paid in full'] += 1;
        else tiers.Partial += 1;
      });
      const totalStudents = seen.size;
      paymentTiers = Object.entries(tiers).map(([label, value]) => ({
        label,
        value,
        percentage: totalStudents ? Math.round((value / totalStudents) * 1000) / 10 : 0,
      }));
    }

    // ---- Comparative + spotlight: grouped attendance by subject/class/teacher/stream
    const comparative = { bySubject: [], byClass: [] };
    const spotlight = { topSubjects: [], topStreams: [], topTeachers: [] };
    let byStreamRows = [];
    if (canViewAttendance) {
      const grouped = await LessonAttendance.findAll({
        where: cur.attendanceWhere,
        attributes: [
          [fn('COUNT', literal('*')), 'total'],
          [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
          [col('timetableSlot.subject_id'), 'subjectId'],
          [col('timetableSlot.grade_level_id'), 'gradeLevelId'],
          [col('timetableSlot.stream_id'), 'streamId'],
          [col('timetableSlot.teacher_id'), 'teacherId'],
        ],
        include: [{ model: TimetableSlot, as: 'timetableSlot', attributes: [], ...(Object.keys(cur.attendanceSlotWhere).length ? { where: cur.attendanceSlotWhere } : {}), required: true }],
        group: ['timetableSlot.subject_id', 'timetableSlot.grade_level_id', 'timetableSlot.stream_id', 'timetableSlot.teacher_id'],
        raw: true,
      });
      const idsOf = (k) => [...new Set(grouped.map((r) => Number(r[k])).filter((id) => id > 0))];
      const [subjectRows, gradeRows, streamRows, teacherRows] = await Promise.all([
        Subject.findAll({ where: { id: { [Op.in]: idsOf('subjectId').length ? idsOf('subjectId') : [-1] } }, attributes: ['id', 'name'], raw: true }),
        GradeLevel.findAll({ where: { id: { [Op.in]: idsOf('gradeLevelId').length ? idsOf('gradeLevelId') : [-1] } }, attributes: ['id', 'name'], raw: true }),
        Stream.findAll({ where: { id: { [Op.in]: idsOf('streamId').length ? idsOf('streamId') : [-1] } }, attributes: ['id', 'name', 'code', 'grade_level_id'], raw: true }),
        User.findAll({ where: { id: { [Op.in]: idsOf('teacherId').length ? idsOf('teacherId') : [-1] } }, attributes: ['id', 'full_name'], raw: true }),
      ]);
      const byId = (rows) => new Map(rows.map((r) => [Number(r.id), r]));
      const subjectsById = byId(subjectRows);
      const gradesById = byId(gradeRows);
      const streamsById = byId(streamRows);
      const teachersById = byId(teacherRows);
      const aggregate = (keyFn, nameFn) => {
        const map = new Map();
        grouped.forEach((row) => {
          const key = keyFn(row);
          if (!key) return;
          const e = map.get(key) || { ...nameFn(row), total: 0, present: 0 };
          e.total += Number(row.total) || 0;
          e.present += Number(row.present) || 0;
          map.set(key, e);
        });
        return [...map.values()].map((e) => ({ ...e, rate: e.total ? Math.round((e.present / e.total) * 1000) / 10 : 0 }));
      };
      comparative.bySubject = aggregate(
        (r) => r.subjectId,
        (r) => ({ subjectId: Number(r.subjectId), name: subjectsById.get(Number(r.subjectId))?.name || 'Subject' })
      ).sort((a, b) => b.rate - a.rate);
      comparative.byClass = aggregate(
        (r) => r.gradeLevelId,
        (r) => ({ gradeLevelId: Number(r.gradeLevelId), name: gradesById.get(Number(r.gradeLevelId))?.name || 'Class' })
      ).sort((a, b) => b.rate - a.rate);
      byStreamRows = aggregate(
        (r) => r.streamId,
        (r) => {
          const stream = streamsById.get(Number(r.streamId));
          return {
            streamId: Number(r.streamId),
            gradeLevelId: Number(stream?.grade_level_id || r.gradeLevelId),
            name: stream ? (stream.code || stream.name) : 'Stream',
            className: gradesById.get(Number(stream?.grade_level_id || r.gradeLevelId))?.name || '',
          };
        }
      );
      const byTeacher = aggregate(
        (r) => r.teacherId,
        (r) => ({ teacherId: Number(r.teacherId), name: teachersById.get(Number(r.teacherId))?.full_name || 'Teacher' })
      );
      spotlight.topSubjects = comparative.bySubject.filter((r) => r.total >= 10).slice(0, 5);
      spotlight.topStreams = [...byStreamRows].filter((r) => r.total >= 10).sort((a, b) => b.rate - a.rate).slice(0, 5);
      spotlight.topTeachers = byTeacher.filter((r) => r.total >= 10).sort((a, b) => b.rate - a.rate).slice(0, 5);
      comparative.byTeacher = byTeacher.sort((a, b) => b.rate - a.rate);
      // Attach stream lookups for the breakdown builder below.
      spotlight._streamsById = streamsById;
      spotlight._gradesById = gradesById;
    }

    // ---- Trend: weekly attendance rate + collections across the term
    const termRow = await Term.findByPk(filters.termId, { attributes: ['start_date', 'end_date', 'name'], raw: true });
    const weekCount = termRow?.start_date && termRow?.end_date
      ? Math.max(1, Math.ceil((new Date(termRow.end_date) - new Date(termRow.start_date)) / (7 * 24 * 60 * 60 * 1000)) + 1)
      : 0;
    const trendWeeks = Array.from({ length: weekCount }, (_, i) => ({
      week: i + 1,
      label: `Week ${i + 1}`,
      attendanceRate: null,
      lessons: 0,
      collectedKes: 0,
    }));
    let streamWeekRows = [];
    if (termRow?.start_date && weekCount) {
      const [dateRows, payDateRows, streamDateRows] = await Promise.all([
        canViewAttendance
          ? LessonAttendance.findAll({
            where: cur.attendanceWhere,
            include: slotInclude(cur),
            attributes: [
              [col('attendance_date'), 'date'],
              [fn('COUNT', literal('*')), 'total'],
              [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
            ],
            group: ['lesson_attendance.attendance_date'],
            raw: true,
          })
          : [],
        canViewFees
          ? RemedialPayment.findAll({
            where: cur.paymentWhere,
            attributes: [
              [fn('DATE', col('paid_at')), 'date'],
              [fn('SUM', col('amount_paid_kes')), 'collected'],
            ],
            group: [fn('DATE', col('paid_at'))],
            raw: true,
          })
          : [],
        canViewAttendance
          ? LessonAttendance.findAll({
            where: cur.attendanceWhere,
            attributes: [
              [col('attendance_date'), 'date'],
              [col('timetableSlot.stream_id'), 'streamId'],
              [fn('COUNT', literal('*')), 'total'],
              [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
            ],
            include: [{ model: TimetableSlot, as: 'timetableSlot', attributes: [], ...(Object.keys(cur.attendanceSlotWhere).length ? { where: cur.attendanceSlotWhere } : {}), required: true }],
            group: ['lesson_attendance.attendance_date', 'timetableSlot.stream_id'],
            raw: true,
          })
          : [],
      ]);
      const weekAgg = new Map();
      dateRows.forEach((r) => {
        const idx = weekIndexForDate(String(termRow.start_date).slice(0, 10), String(r.date).slice(0, 10));
        if (!idx || idx > weekCount) return;
        const e = weekAgg.get(idx) || { total: 0, present: 0 };
        e.total += Number(r.total) || 0;
        e.present += Number(r.present) || 0;
        weekAgg.set(idx, e);
      });
      weekAgg.forEach((e, idx) => {
        trendWeeks[idx - 1].lessons = e.total;
        trendWeeks[idx - 1].attendanceRate = e.total ? Math.round((e.present / e.total) * 1000) / 10 : null;
      });
      payDateRows.forEach((r) => {
        if (!r.date) return;
        const idx = weekIndexForDate(String(termRow.start_date).slice(0, 10), String(r.date).slice(0, 10));
        if (!idx || idx > weekCount) return;
        trendWeeks[idx - 1].collectedKes += Number(r.collected) || 0;
      });
      streamWeekRows = streamDateRows;
    }

    // ---- Breakdown table by stream
    let breakdownByStream = [];
    if (canViewLearnerData || canViewFees || canViewAttendance) {
      const [streamEnrollments, streamPaidRows] = await Promise.all([
        (canViewLearnerData || canViewFees)
          ? StudentEnrollment.findAll({
            where: cur.enrollmentWhere,
            attributes: ['student_id', 'stream_id', 'grade_level_id'],
            raw: true,
          })
          : [],
        canViewFees
          ? RemedialPayment.findAll({
            where: cur.paymentWhere,
            attributes: [[col('student_id'), 'studentId'], [fn('SUM', col('amount_paid_kes')), 'paid']],
            group: ['student_id'],
            raw: true,
          })
          : [],
      ]);
      const paidByStudent = new Map(streamPaidRows.map((r) => [Number(r.studentId), Number(r.paid) || 0]));
      const perStream = new Map();
      const ensure = (streamId, gradeLevelId) => {
        if (!streamId) return null;
        if (!perStream.has(streamId)) {
          perStream.set(streamId, {
            streamId: Number(streamId),
            gradeLevelId: Number(gradeLevelId) || null,
            name: 'Stream',
            className: '',
            students: 0,
            expectedKes: 0,
            collectedKes: 0,
            _studentIds: new Set(),
          });
        }
        return perStream.get(streamId);
      };
      streamEnrollments.forEach((e) => {
        const entry = ensure(e.stream_id, e.grade_level_id);
        if (!entry || entry._studentIds.has(e.student_id)) return;
        entry._studentIds.add(e.student_id);
        entry.students += 1;
        entry.expectedKes += curFees.get(Number(e.grade_level_id)) || 0;
        entry.collectedKes += paidByStudent.get(Number(e.student_id)) || 0;
      });
      const streamsById = spotlight._streamsById || new Map();
      const gradesById = spotlight._gradesById || new Map();
      const extraStreamIds = [...perStream.keys()].filter((id) => !streamsById.has(Number(id)));
      let extraStreams = [];
      if (extraStreamIds.length) {
        extraStreams = await Stream.findAll({
          where: { id: { [Op.in]: extraStreamIds } },
          attributes: ['id', 'name', 'code', 'grade_level_id'],
          raw: true,
        });
        const extraGrades = await GradeLevel.findAll({
          where: { id: { [Op.in]: [...new Set(extraStreams.map((s) => s.grade_level_id))] } },
          attributes: ['id', 'name'],
          raw: true,
        });
        extraGrades.forEach((g) => gradesById.set(Number(g.id), g));
        extraStreams.forEach((s) => streamsById.set(Number(s.id), s));
      }
      const attByStream = new Map(byStreamRows.map((r) => [Number(r.streamId), r]));
      // Mini trend per stream: weekly attendance rates.
      const streamTrend = new Map();
      if (termRow?.start_date) {
        streamWeekRows.forEach((r) => {
          const idx = weekIndexForDate(String(termRow.start_date).slice(0, 10), String(r.date).slice(0, 10));
          if (!idx) return;
          const key = `${r.streamId}:${idx}`;
          const e = streamTrend.get(key) || { total: 0, present: 0 };
          e.total += Number(r.total) || 0;
          e.present += Number(r.present) || 0;
          streamTrend.set(key, e);
        });
      }
      const allStreamIds = new Set([...attByStream.keys(), ...perStream.keys()]);
      breakdownByStream = [...allStreamIds].map((streamId) => {
        const att = attByStream.get(Number(streamId)) || { total: 0, present: 0, rate: 0 };
        const stream = streamsById.get(Number(streamId));
        const base = perStream.get(String(streamId)) || perStream.get(Number(streamId)) || { students: 0, expectedKes: 0, collectedKes: 0 };
        const trend = [];
        for (let w = 1; w <= Math.max(weekCount, 0); w += 1) {
          const e = streamTrend.get(`${streamId}:${w}`);
          trend.push(e && e.total ? Math.round((e.present / e.total) * 1000) / 10 : null);
        }
        return {
          streamId: Number(streamId),
          name: stream ? (stream.code || stream.name) : att.name || 'Stream',
          className: stream ? (gradesById.get(Number(stream.grade_level_id))?.name || att.className || '') : (att.className || ''),
          students: base.students || 0,
          expectedKes: base.expectedKes || 0,
          collectedKes: base.collectedKes || 0,
          collectionRate: base.expectedKes ? Math.round(((base.collectedKes || 0) / base.expectedKes) * 1000) / 10 : null,
          attendanceRate: att.rate ?? 0,
          lessons: att.total || 0,
          trend,
        };
      }).sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
    }
    delete spotlight._streamsById;
    delete spotlight._gradesById;

    return res.json({
      success: true,
      data: {
        filters,
        previousTerm: prevTerm ? { termId: prevTerm.id, academicYearId: prevTerm.academic_year_id, name: prevTerm.name } : null,
        scope: {
          role: req.user.activeRole,
          sectionId: filters.sectionId,
        },
        kpis,
        distribution: { attendanceStatus, paymentTiers },
        comparative,
        trend: { weeks: trendWeeks },
        spotlight: {
          topSubjects: spotlight.topSubjects,
          topStreams: spotlight.topStreams,
          topTeachers: spotlight.topTeachers,
        },
        breakdown: { byStream: breakdownByStream },
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getOverview };
