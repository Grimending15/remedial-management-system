const { Op, fn, col, literal } = require('sequelize');
const {
  Term,
  TimetableSlot,
  LessonStatusRecord,
  RemedialPayment,
  StudentEnrollment,
  GradeLevel,
  Stream,
  Subject,
  User,
} = require('../../database/models');

// Analytics aggregation endpoint: SQL-grouped metrics scoped to the caller's
// role (req.authScope, same scoping as the remedial dashboard). Optional
// section-level filters (academicYearId, termId, sectionId, gradeLevelId,
// streamId, subjectId, dateFrom, dateTo, paymentMethod, lessonStatus,
// teacherId) can only narrow the caller's scope.
//
// Note: Attendance metrics represent TEACHER lesson delivery/attendance
// (from LessonStatusRecord), NOT student attendance.

const {
  parseId,
  parseDate,
  weekIndexForDate,
  buildScopes,
  previousTermOf,
  lessonSlotInclude,
  teacherAttendanceTotals,
  studentCount,
  feeMap,
  expectedKes,
  collectedKes,
  enrollmentAnalytics,
  teacherAttendanceExtras,
  financeExtras,
  lessonAnalytics,
} = require('./analyticsService');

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
      paymentMethod: req.query.paymentMethod || null,
      lessonStatus: req.query.lessonStatus || req.query.attendanceStatus || null,
      teacherId: parseId(req.query.teacherId),
    };
    if (!filters.academicYearId || !filters.termId) {
      return res.json({ success: true, data: { filters, kpis: {}, distribution: {}, comparative: {}, trend: { weeks: [] }, spotlight: {}, breakdown: { byStream: [] } } });
    }

    const perms = req.resolvedPermissions || [];
    const isPanelHead = req.user.activeRole === 'panel_head';
    const canViewLearnerData = !isPanelHead && perms.includes('learners.view');
    // Remedial clerks see payments analytics only; teacher attendance / lesson
    // delivery is visible to roles that can view timetables or lesson statuses.
    const canViewAttendance =
      req.user.activeRole !== 'remedial_clerk' &&
      (req.user.activeRole === 'superadmin' ||
        req.user.activeRole === 'panel_head' ||
        perms.includes('lessons.status.manage') ||
        perms.includes('timetable.view') ||
        perms.includes('attendance.view'));
    const canViewFees = req.user.activeRole === 'superadmin' || perms.includes('fees.view');

    const mk = (yearId, termId) => buildScopes(req, { ...filters, academicYearId: yearId, termId });
    const cur = mk(filters.academicYearId, filters.termId);
    const prevTerm = await previousTermOf(filters.academicYearId, filters.termId);
    const prev = prevTerm ? mk(prevTerm.academic_year_id, prevTerm.id) : null;

    const [curStudents, prevStudents, curAtt, prevAtt, curFees, prevFees] = await Promise.all([
      studentCount(cur, canViewLearnerData, req.user.activeRole), prev ? studentCount(prev, canViewLearnerData, req.user.activeRole) : Promise.resolve(null),
      teacherAttendanceTotals(cur, canViewAttendance), prev ? teacherAttendanceTotals(prev, canViewAttendance) : Promise.resolve(null),
      feeMap(cur, canViewFees), prev ? feeMap(prev, canViewFees) : Promise.resolve(null),
    ]);
    const [curExpected, prevExpected, curCollected, prevCollected] = canViewFees
      ? await Promise.all([
        expectedKes(cur, curFees, canViewFees), prev ? expectedKes(prev, prevFees, canViewFees) : Promise.resolve(null),
        collectedKes(cur, canViewFees), prev ? collectedKes(prev, canViewFees) : Promise.resolve(null),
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
      teacherAttendanceRate: deltaOf(curAtt.rate, prevAtt?.rate, 'pp'),
      lessonsRecorded: { value: curAtt.total, previous: prevAtt?.total ?? null, delta: prevAtt ? curAtt.total - prevAtt.total : null, unit: 'count' },
      collectedKes: deltaOf(canViewFees ? curCollected : null, canViewFees ? prevCollected : null, 'kes'),
      collectionRate: deltaOf(collectionRate, prevCollectionRate, 'pp'),
    };

    // ---- Distribution: teacher lesson status + payment tiers
    const STATUS_LABELS = { ATTENDED: 'Completed', MAKEUP: 'Rescheduled', MISSED: 'Missed' };
    let attendanceStatus = [];
    if (canViewAttendance) {
      const rows = await LessonStatusRecord.findAll({
        where: cur.statusRecordWhere,
        include: lessonSlotInclude(cur),
        attributes: [[col('status'), 'status'], [fn('COUNT', literal('*')), 'total']],
        group: ['lesson_status_records.status'],
        raw: true,
      });
      const totalAll = rows.reduce((s, r) => s + (Number(r.total) || 0), 0);
      attendanceStatus = rows.map((r) => ({
        status: r.status,
        label: STATUS_LABELS[r.status] || r.status,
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

    // ---- Comparative + spotlight: grouped teacher lesson delivery by subject/class/teacher/stream
    const comparative = { bySubject: [], byClass: [] };
    const spotlight = { topSubjects: [], topStreams: [], topTeachers: [] };
    let byStreamRows = [];
    if (canViewAttendance) {
      const grouped = await LessonStatusRecord.findAll({
        where: cur.statusRecordWhere,
        attributes: [
          [fn('COUNT', literal('*')), 'total'],
          [fn('SUM', literal("CASE WHEN `lesson_status_records`.`status` IN ('ATTENDED', 'MAKEUP') THEN 1 ELSE 0 END")), 'delivered'],
          [col('lesson.subject_id'), 'subjectId'],
          [col('lesson.grade_level_id'), 'gradeLevelId'],
          [col('lesson.stream_id'), 'streamId'],
          [col('lesson.teacher_id'), 'teacherId'],
        ],
        include: [{ model: TimetableSlot, as: 'lesson', attributes: [], where: cur.statusSlotWhere, required: true }],
        group: ['lesson.subject_id', 'lesson.grade_level_id', 'lesson.stream_id', 'lesson.teacher_id'],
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
          const e = map.get(key) || { ...nameFn(row), total: 0, delivered: 0 };
          e.total += Number(row.total) || 0;
          e.delivered += Number(row.delivered) || 0;
          map.set(key, e);
        });
        return [...map.values()].map((e) => ({ ...e, rate: e.total ? Math.round((e.delivered / e.total) * 1000) / 10 : 0 }));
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
      spotlight.topSubjects = comparative.bySubject.filter((r) => r.total >= 3).slice(0, 5);
      spotlight.topStreams = [...byStreamRows].filter((r) => r.total >= 3).sort((a, b) => b.rate - a.rate).slice(0, 5);
      spotlight.topTeachers = byTeacher.filter((r) => r.total >= 3).sort((a, b) => b.rate - a.rate).slice(0, 5);
      spotlight.allSubjects = [...comparative.bySubject];
      spotlight.allStreams = [...byStreamRows].sort((a, b) => b.rate - a.rate);
      spotlight.allTeachers = [...byTeacher].sort((a, b) => b.rate - a.rate);
      comparative.byTeacher = byTeacher.sort((a, b) => b.rate - a.rate);
      spotlight._streamsById = streamsById;
      spotlight._gradesById = gradesById;
    }

    // ---- Trend: weekly teacher attendance rate + collections across the term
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
          ? LessonStatusRecord.findAll({
            where: cur.statusRecordWhere,
            include: lessonSlotInclude(cur),
            attributes: [
              [col('scheduled_date'), 'date'],
              [fn('COUNT', literal('*')), 'total'],
              [fn('SUM', literal("CASE WHEN `lesson_status_records`.`status` IN ('ATTENDED', 'MAKEUP') THEN 1 ELSE 0 END")), 'delivered'],
            ],
            group: ['lesson_status_records.scheduled_date'],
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
          ? LessonStatusRecord.findAll({
            where: cur.statusRecordWhere,
            attributes: [
              [col('scheduled_date'), 'date'],
              [col('lesson.stream_id'), 'streamId'],
              [fn('COUNT', literal('*')), 'total'],
              [fn('SUM', literal("CASE WHEN `lesson_status_records`.`status` IN ('ATTENDED', 'MAKEUP') THEN 1 ELSE 0 END")), 'delivered'],
            ],
            include: [{ model: TimetableSlot, as: 'lesson', attributes: [], where: cur.statusSlotWhere, required: true }],
            group: ['lesson_status_records.scheduled_date', 'lesson.stream_id'],
            raw: true,
          })
          : [],
      ]);
      const weekAgg = new Map();
      dateRows.forEach((r) => {
        const idx = weekIndexForDate(String(termRow.start_date).slice(0, 10), String(r.date).slice(0, 10));
        if (!idx || idx > weekCount) return;
        const e = weekAgg.get(idx) || { total: 0, delivered: 0 };
        e.total += Number(r.total) || 0;
        e.delivered += Number(r.delivered) || 0;
        weekAgg.set(idx, e);
      });
      weekAgg.forEach((e, idx) => {
        trendWeeks[idx - 1].lessons = e.total;
        trendWeeks[idx - 1].attendanceRate = e.total ? Math.round((e.delivered / e.total) * 1000) / 10 : null;
      });
      payDateRows.forEach((r) => {
        if (!r.date) return;
        const idx = weekIndexForDate(String(termRow.start_date).slice(0, 10), String(r.date).slice(0, 10));
        if (!idx || idx > weekCount) return;
        trendWeeks[idx - 1].collectedKes += Number(r.collected) || 0;
      });
      streamWeekRows = streamDateRows;
    }

    // ---- Detailed datasets (enrollment, teacher attendance extras, finance, lessons)
    const isClerk = req.user.activeRole === 'remedial_clerk';
    const [enrollmentData, attendanceExtraData, financeData, lessonData] = await Promise.all([
      enrollmentAnalytics(cur, filters.academicYearId, canViewLearnerData && !isClerk),
      teacherAttendanceExtras(cur, canViewAttendance, termRow, weekCount, tc.today),
      financeExtras(cur, canViewFees, filters.academicYearId),
      lessonAnalytics(cur, canViewAttendance),
    ]);
    if (canViewFees) {
      financeData.outstanding = {
        expectedKes: curExpected,
        collectedKes: curCollected,
        outstandingKes: Math.max(curExpected - curCollected, 0),
      };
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
          const e = streamTrend.get(key) || { total: 0, delivered: 0 };
          e.total += Number(r.total) || 0;
          e.delivered += Number(r.delivered) || 0;
          streamTrend.set(key, e);
        });
      }
      const allStreamIds = new Set([...attByStream.keys(), ...perStream.keys()]);
      breakdownByStream = [...allStreamIds].map((streamId) => {
        const att = attByStream.get(Number(streamId)) || { total: 0, delivered: 0, rate: 0 };
        const stream = streamsById.get(Number(streamId));
        const base = perStream.get(String(streamId)) || perStream.get(Number(streamId)) || { students: 0, expectedKes: 0, collectedKes: 0 };
        const trend = [];
        for (let w = 1; w <= Math.max(weekCount, 0); w += 1) {
          const e = streamTrend.get(`${streamId}:${w}`);
          trend.push(e && e.total ? Math.round((e.delivered / e.total) * 1000) / 10 : null);
        }
        return {
          streamId: Number(streamId),
          gradeLevelId: stream ? Number(stream.grade_level_id) : (att.gradeLevelId ? Number(att.gradeLevelId) : null),
          name: stream ? (stream.code || stream.name) : att.name || 'Stream',
          className: stream ? (gradesById.get(Number(stream.grade_level_id))?.name || att.className || '') : (att.className || ''),
          students: base.students || 0,
          expectedKes: base.expectedKes || 0,
          collectedKes: base.collectedKes || 0,
          collectionRate: base.expectedKes ? Math.round(((base.collectedKes || 0) / base.expectedKes) * 1000) / 10 : null,
          attendanceRate: att.rate ?? 0,
          delivered: att.delivered || 0,
          lessons: att.total || 0,
          trend,
        };
      }).sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
    }

    const byClassMap = new Map();
    breakdownByStream.forEach((row) => {
      const key = row.gradeLevelId || row.className || 'Class';
      const entry = byClassMap.get(key) || {
        gradeLevelId: row.gradeLevelId || null,
        className: row.className || 'Class',
        students: 0,
        expectedKes: 0,
        collectedKes: 0,
        lessons: 0,
        delivered: 0,
        streams: [],
      };
      entry.students += row.students || 0;
      entry.expectedKes += row.expectedKes || 0;
      entry.collectedKes += row.collectedKes || 0;
      entry.lessons += row.lessons || 0;
      entry.delivered += row.delivered || 0;
      entry.streams.push(row);
      byClassMap.set(key, entry);
    });
    const breakdownByClass = [...byClassMap.values()]
      .map((entry) => ({
        gradeLevelId: entry.gradeLevelId,
        className: entry.className,
        students: entry.students,
        expectedKes: entry.expectedKes,
        collectedKes: entry.collectedKes,
        collectionRate: entry.expectedKes ? Math.round((entry.collectedKes / entry.expectedKes) * 1000) / 10 : null,
        attendanceRate: entry.lessons ? Math.round((entry.delivered / entry.lessons) * 1000) / 10 : 0,
        lessons: entry.lessons,
        streamsCount: entry.streams.length,
        streams: entry.streams,
      }))
      .sort((a, b) => a.className.localeCompare(b.className));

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
          allSubjects: spotlight.allSubjects || [],
          allStreams: spotlight.allStreams || [],
          allTeachers: spotlight.allTeachers || [],
        },
        breakdown: { byStream: breakdownByStream, byClass: breakdownByClass },
        visibility: {
          learners: canViewLearnerData,
          attendance: canViewAttendance,
          fees: canViewFees,
          clerkPaymentsOnly: isClerk,
        },
        enrollment: enrollmentData,
        attendanceExtra: attendanceExtraData,
        finance: financeData,
        lessons: lessonData,
        teachers: lessonData.teacherDelivery.map((r) => ({ id: r.teacherId, name: r.name })),
      },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getOverview };
