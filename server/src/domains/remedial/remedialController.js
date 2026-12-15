const { Op, fn, col, literal } = require('sequelize');
const {
  sequelize,
  AcademicYear,
  Term,
  TimetableSlot,
  LessonAttendance,
  RemedialFeeStructure,
  RemedialPayment,
  RemedialClaim,
  StudentEnrollment,
  Student,
  Section,
  GradeLevel,
  Stream,
  Subject,
  PanelHeadAssignment,
  ParentStudent,
  Period,
  User,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const analyticsService = require('../analytics/analyticsService');

async function getDashboardData(req, res, next) {
  try {
    const { academicYearId, termId, sectionId } = req.temporalContext;
    const scope = req.authScope;
    const isClassTeacher = req.user.activeRole === 'class_teacher';
    const isPanelHead = req.user.activeRole === 'panel_head';
    const canViewLearnerData = !isPanelHead && req.resolvedPermissions?.includes('learners.view');
    const canViewAttendance = !isPanelHead && req.resolvedPermissions?.includes('attendance.view');
    const canViewFees = req.user.activeRole === 'superadmin' ||
      req.resolvedPermissions?.includes('fees.view');

    const slotWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
    };
    const attendanceWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
    };
    const feeWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
    };
    const paymentWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
    };
    const enrollmentWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
    };

    if (sectionId) {
      slotWhere.section_id = sectionId;
      feeWhere.section_id = sectionId;
      enrollmentWhere.section_id = sectionId;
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
        if (scope.subjectIds?.length) {
          slotWhere.subject_id = { [Op.in]: scope.subjectIds };
        }
        if (scope.streamIds?.length) {
          slotWhere.stream_id = { [Op.in]: scope.streamIds };
          enrollmentWhere.stream_id = { [Op.in]: scope.streamIds };
        }
        if (req.user.activeRole === 'teacher') {
          slotWhere.teacher_id = req.user.id;
        }
      }
    }
    if (isPanelHead) {
      const scopes = (scope?.panelHeadScopes || []).filter(
        ({ sectionId: assignedSectionId }) =>
          !scope.selectedSectionId ||
          Number(scope.selectedSectionId) === Number(assignedSectionId)
      );
      slotWhere[Op.or] = scopes.length
        ? scopes.map(({ sectionId: assignedSectionId, subjectId }) => ({
            section_id: assignedSectionId,
            subject_id: subjectId,
          }))
        : [{ section_id: -1, subject_id: -1 }];
    }

    const enrollmentRows = canViewLearnerData
      ? await StudentEnrollment.findAll({
          where: enrollmentWhere,
          attributes: ['student_id'],
          raw: true,
        })
      : [];
    const dashboardStudentIds = [...new Set(enrollmentRows.map((enrollment) => enrollment.student_id))];
    const visibleStudentIds = dashboardStudentIds.length ? dashboardStudentIds : [-1];
    attendanceWhere.student_id = { [Op.in]: visibleStudentIds };
    paymentWhere.student_id = { [Op.in]: visibleStudentIds };
    const attendanceSlotWhere = {};
    if (sectionId) {
      attendanceSlotWhere.section_id = sectionId;
    } else if (scope?.sectionIds?.length && !isClassTeacher) {
      attendanceSlotWhere.section_id = { [Op.in]: scope.sectionIds };
    }
    if (scope && !scope.isUnrestricted) {
      if (scope.gradeLevelIds?.length && !isClassTeacher) {
        attendanceSlotWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
      }
      if (req.user.activeRole === 'teacher') {
        attendanceSlotWhere.teacher_id = req.user.id;
      }
      if (scope.streamIds?.length) {
        attendanceSlotWhere.stream_id = { [Op.in]: scope.streamIds };
      }
      if (scope.subjectIds?.length) {
        attendanceSlotWhere.subject_id = { [Op.in]: scope.subjectIds };
      }
    }
    const hasAttendanceSlotScope = Object.keys(attendanceSlotWhere).length > 0;
    const attendanceCountIncludes = hasAttendanceSlotScope
      ? [{
          model: TimetableSlot,
          as: 'timetableSlot',
          where: attendanceSlotWhere,
          required: true,
        }]
      : [];

    const [
      timetableSlots,
      attendances,
      feeStructures,
      payments,
      paymentsCount,
      studentsCount,
      attendanceRecordsCount,
      presentCount,
      absentCount,
    ] =
      await Promise.all([
        TimetableSlot.findAll({
          where: slotWhere,
          include: [
            { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
            { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name'] },
            { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
            { model: Subject, as: 'subject', attributes: ['id', 'code', 'name'] },
            { model: Period, as: 'period', attributes: ['id', 'name', 'start_time', 'end_time'] },
            { model: User, as: 'teacher', attributes: ['id', 'full_name', 'staff_number'] },
          ],
          order: [['day_of_week', 'ASC']],
        }),
        canViewAttendance ? LessonAttendance.findAll({
          where: attendanceWhere,
          include: [
            {
              model: Student,
              as: 'student',
              attributes: ['id', 'admission_number', 'full_name', 'current_status'],
            },
            {
              model: TimetableSlot,
              as: 'timetableSlot',
              where: hasAttendanceSlotScope ? attendanceSlotWhere : undefined,
              required: hasAttendanceSlotScope,
              include: [
                { model: Subject, as: 'subject', attributes: ['id', 'code', 'name'] },
                { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
                { model: Stream, as: 'stream', attributes: ['id', 'name'] },
                { model: Period, as: 'period', attributes: ['id', 'name'] },
              ],
            },
          ],
          order: [['attendance_date', 'DESC']],
          limit: 50,
        }) : [],
        canViewFees
          ? RemedialFeeStructure.findAll({
              where: feeWhere,
              include: [
                { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
                { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name'] },
              ],
            })
          : [],
        canViewFees
          ? RemedialPayment.findAll({
              where: paymentWhere,
              include: [
                {
                  model: Student,
                  as: 'student',
                  attributes: ['id', 'admission_number', 'full_name'],
                },
              ],
              order: [['paid_at', 'DESC']],
              limit: 50,
            })
          : [],
        canViewFees ? RemedialPayment.count({ where: paymentWhere }) : 0,
        canViewLearnerData ? StudentEnrollment.count({
          where: enrollmentWhere,
          distinct: true,
          col: 'student_id',
        }) : 0,
        canViewAttendance ? LessonAttendance.count({
          where: { ...attendanceWhere },
          include: attendanceCountIncludes,
          distinct: true,
          col: 'id',
        }) : 0,
        canViewAttendance ? LessonAttendance.count({
          where: { ...attendanceWhere, status: 'PRESENT' },
          include: attendanceCountIncludes,
          distinct: true,
          col: 'id',
        }) : 0,
        canViewAttendance ? LessonAttendance.count({
          where: { ...attendanceWhere, status: 'ABSENT' },
          include: attendanceCountIncludes,
          distinct: true,
          col: 'id',
        }) : 0,
      ]);

    const streamAttendanceRates = req.user.activeRole === 'teacher'
      ? (scope?.streamIds && scope.streamIds.length > 0
          ? await (async () => {
              const streamIds = scope.streamIds.map(Number).filter((id) => id > 0);
              const [streams, rows] = await Promise.all([
                Stream.findAll({
                  where: { id: { [Op.in]: streamIds.length ? streamIds : [-1] } },
                  include: [{ model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] }],
                  attributes: ['id', 'name'],
                }),
                LessonAttendance.findAll({
                  where: { ...attendanceWhere, status: { [Op.ne]: 'EXCUSED' } },
                  include: [{
                    model: TimetableSlot,
                    as: 'timetableSlot',
                    attributes: ['stream_id'],
                    where: { stream_id: { [Op.in]: streamIds.length ? streamIds : [-1] } },
                    required: true,
                  }],
                  attributes: ['status'],
                  raw: true,
                }),
              ]);
              const totalByStream = {};
              const presentByStream = {};
              for (const row of rows) {
                const streamId = Number(row['timetableSlot.stream_id'] ?? row.timetableSlot?.stream_id);
                if (!streamId) continue;
                totalByStream[streamId] = (totalByStream[streamId] || 0) + 1;
                if (row.status === 'PRESENT') {
                  presentByStream[streamId] = (presentByStream[streamId] || 0) + 1;
                }
              }
              return streamIds.map((streamId) => {
                const stream = streams.find((s) => Number(s.id) === streamId);
                const total = totalByStream[streamId] || 0;
                const present = presentByStream[streamId] || 0;
                return {
                  id: streamId,
                  name: stream?.name,
                  gradeName: stream?.gradeLevel?.name || '',
                  total,
                  present,
                  rate: total ? Math.round((present / total) * 100) : null,
                };
              });
            })()
          : undefined)
      : undefined;

    const teachersCount = new Set(timetableSlots.map((slot) => slot.teacher?.id).filter(Boolean)).size;
    let assignmentHeading = null;
    if (req.user.activeRole === 'academic_chair' && scope?.gradeLevelIds?.length) {
      const assignedGrades = await GradeLevel.findAll({
        where: { id: { [Op.in]: scope.gradeLevelIds } },
        attributes: ['name'],
        order: [['grade_number', 'ASC']],
      });
      assignmentHeading = assignedGrades.map((grade) => grade.name).join(', ') || null;
    } else if (req.user.activeRole === 'class_teacher' && scope?.streamIds?.length) {
      const assignedStreams = await Stream.findAll({
        where: { id: { [Op.in]: scope.streamIds } },
        attributes: ['name'],
        include: [{ model: GradeLevel, as: 'gradeLevel', attributes: ['name'] }],
        order: [['name', 'ASC']],
      });
      assignmentHeading =
        assignedStreams
          .map((stream) => [stream.gradeLevel?.name, stream.name].filter(Boolean).join(' '))
          .join(', ') || null;
    } else if (req.user.activeRole === 'teacher') {
      assignmentHeading = [...new Set(
        timetableSlots
          .filter((slot) => slot.stream)
          .map((slot) => [slot.gradeLevel?.name, slot.stream?.name].filter(Boolean).join(' '))
          .filter(Boolean)
      )].join(', ') || null;
    } else if (req.user.activeRole === 'panel_head') {
      const panelAssignments = await PanelHeadAssignment.findAll({
        where: { user_id: req.user.id },
        include: [
          { model: Subject, as: 'subject', attributes: ['name'] },
          { model: Section, as: 'section', attributes: ['name'] },
        ],
      });
      const panelSubjects = [...new Set(panelAssignments.map((assignment) => assignment.subject?.name).filter(Boolean))];
      const panelSections = [...new Set(panelAssignments.map((assignment) => assignment.section?.name).filter(Boolean))];
      assignmentHeading = [...panelSubjects, ...panelSections].join(' · ') || null;
    }
    const totalCollectedKes = canViewFees
      ? Number(await RemedialPayment.sum('amount_paid_kes', { where: paymentWhere })) || 0
      : undefined;
    if (payments.length) {
      const paymentEnrollments = await StudentEnrollment.findAll({
        where: {
          student_id: { [Op.in]: [...new Set(payments.map((payment) => payment.student_id))] },
          academic_year_id: academicYearId,
          term_id: termId,
        },
        attributes: ['student_id'],
        include: [
          { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
          { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
        ],
      });
      const enrollmentByStudent = new Map(paymentEnrollments.map((enrollment) => [Number(enrollment.student_id), enrollment]));
      payments.forEach((payment) => {
        const enrollment = enrollmentByStudent.get(Number(payment.student_id));
        if (enrollment) {
          payment.setDataValue('gradeLevel', enrollment.gradeLevel);
          payment.setDataValue('stream', enrollment.stream);
        }
      });
    }

    const parentsCount = canViewLearnerData
      ? await ParentStudent.count({
          distinct: true,
          col: 'parent_id',
          where: { student_id: { [Op.in]: visibleStudentIds } },
        })
      : 0;

    // Attendance analytics: one grouped pass, then name lookups in batch.
    const attendanceAnalytics = { bySection: [], byClass: [], byStream: [], bySubject: [], byTeacher: [] };
    if (canViewAttendance) {
      const groupedRows = await LessonAttendance.findAll({
        where: attendanceWhere,
        attributes: [
          [fn('COUNT', literal('*')), 'total'],
          [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
          [col('timetableSlot.section_id'), 'sectionId'],
          [col('timetableSlot.grade_level_id'), 'gradeLevelId'],
          [col('timetableSlot.stream_id'), 'streamId'],
          [col('timetableSlot.subject_id'), 'subjectId'],
          [col('timetableSlot.teacher_id'), 'teacherId'],
        ],
        include: [{
          model: TimetableSlot,
          as: 'timetableSlot',
          attributes: [],
          ...(hasAttendanceSlotScope ? { where: attendanceSlotWhere, required: true } : {}),
        }],
        group: [
          'timetableSlot.section_id',
          'timetableSlot.grade_level_id',
          'timetableSlot.stream_id',
          'timetableSlot.subject_id',
          'timetableSlot.teacher_id',
        ],
        raw: true,
      });

      const idsOf = (key) => [...new Set(groupedRows.map((r) => Number(r[key])).filter((id) => id > 0))];
      const [sectionRows, gradeRows, streamRows, subjectRows, teacherRows] = await Promise.all([
        Section.findAll({ where: { id: { [Op.in]: idsOf('sectionId').length ? idsOf('sectionId') : [-1] } }, attributes: ['id', 'name', 'code'], raw: true }),
        GradeLevel.findAll({ where: { id: { [Op.in]: idsOf('gradeLevelId').length ? idsOf('gradeLevelId') : [-1] } }, attributes: ['id', 'name', 'section_id'], raw: true }),
        Stream.findAll({ where: { id: { [Op.in]: idsOf('streamId').length ? idsOf('streamId') : [-1] } }, attributes: ['id', 'name', 'code', 'grade_level_id'], raw: true }),
        Subject.findAll({ where: { id: { [Op.in]: idsOf('subjectId').length ? idsOf('subjectId') : [-1] } }, attributes: ['id', 'name'], raw: true }),
        User.findAll({ where: { id: { [Op.in]: idsOf('teacherId').length ? idsOf('teacherId') : [-1] } }, attributes: ['id', 'full_name'], raw: true }),
      ]);
      const byId = (rows) => new Map(rows.map((r) => [Number(r.id), r]));
      const sectionsById = byId(sectionRows);
      const gradesById = byId(gradeRows);
      const streamsById = byId(streamRows);
      const subjectsById = byId(subjectRows);
      const teachersById = byId(teacherRows);

      const aggregate = (keyFn, nameFn) => {
        const map = new Map();
        for (const row of groupedRows) {
          const key = keyFn(row);
          if (!key) continue;
          const entry = map.get(key) || { ...nameFn(row), total: 0, present: 0 };
          entry.total += Number(row.total) || 0;
          entry.present += Number(row.present) || 0;
          map.set(key, entry);
        }
        return [...map.values()]
          .map((entry) => ({ ...entry, rate: entry.total ? Math.round((entry.present / entry.total) * 100) : 0 }))
          .sort((a, b) => b.total - a.total);
      };

      attendanceAnalytics.bySection = aggregate(
        (r) => r.sectionId,
        (r) => ({ sectionId: Number(r.sectionId), name: sectionsById.get(Number(r.sectionId))?.name || 'Section' })
      );
      attendanceAnalytics.byClass = aggregate(
        (r) => r.gradeLevelId,
        (r) => ({
          gradeLevelId: Number(r.gradeLevelId),
          sectionId: Number(gradesById.get(Number(r.gradeLevelId))?.section_id || r.sectionId),
          sectionName: sectionsById.get(Number(gradesById.get(Number(r.gradeLevelId))?.section_id || r.sectionId))?.name || '',
          name: gradesById.get(Number(r.gradeLevelId))?.name || 'Class',
          className: gradesById.get(Number(r.gradeLevelId))?.name || 'Class',
        })
      );
      attendanceAnalytics.byStream = aggregate(
        (r) => r.streamId,
        (r) => {
          const stream = streamsById.get(Number(r.streamId));
          return {
            streamId: Number(r.streamId),
            gradeLevelId: Number(stream?.grade_level_id || r.gradeLevelId),
            sectionId: Number(gradesById.get(Number(stream?.grade_level_id || r.gradeLevelId))?.section_id || r.sectionId),
            sectionName: sectionsById.get(Number(gradesById.get(Number(stream?.grade_level_id || r.gradeLevelId))?.section_id || r.sectionId))?.name || '',
            name: stream ? `${stream.code || stream.name}` : 'Stream',
            className: gradesById.get(Number(stream?.grade_level_id || r.gradeLevelId))?.name || '',
          };
        }
      );
      attendanceAnalytics.bySubject = aggregate(
        (r) => r.subjectId,
        (r) => ({ subjectId: Number(r.subjectId), name: subjectsById.get(Number(r.subjectId))?.name || 'Subject' })
      );
      attendanceAnalytics.byTeacher = aggregate(
        (r) => r.teacherId,
        (r) => ({ teacherId: Number(r.teacherId), name: teachersById.get(Number(r.teacherId))?.full_name || 'Teacher' })
      );
    }

    // This week's attendance (Mon-Sun containing today, within the term).
    const weeklyAttendance = { weekStart: null, weekEnd: null, days: [], present: 0, total: 0, rate: 0 };
    if (canViewAttendance && req.temporalContext.today) {
      const todayDate = new Date(`${req.temporalContext.today}T00:00:00.000Z`);
      const monday = new Date(todayDate);
      monday.setUTCDate(todayDate.getUTCDate() - ((todayDate.getUTCDay() + 6) % 7));
      const sunday = new Date(monday);
      sunday.setUTCDate(monday.getUTCDate() + 6);
      const isoOf = (d) => d.toISOString().slice(0, 10);
      const weekStart = isoOf(monday);
      const weekEnd = isoOf(sunday);
      const weeklyRows = await LessonAttendance.findAll({
        where: {
          ...attendanceWhere,
          attendance_date: { [Op.between]: [weekStart, weekEnd] },
        },
        attributes: [
          [fn('COUNT', literal('*')), 'total'],
          [fn('SUM', literal("CASE WHEN `lesson_attendance`.`status` = 'PRESENT' THEN 1 ELSE 0 END")), 'present'],
          [col('attendance_date'), 'date'],
        ],
        ...(hasAttendanceSlotScope
          ? {
            include: [{
              model: TimetableSlot,
              as: 'timetableSlot',
              attributes: [],
              where: attendanceSlotWhere,
              required: true,
            }],
          }
          : {}),
        group: ['attendance_date'],
        raw: true,
      });
      const byDate = new Map(weeklyRows.map((r) => [String(r.date).slice(0, 10), r]));
      const dayCodes = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
      weeklyAttendance.weekStart = weekStart;
      weeklyAttendance.weekEnd = weekEnd;
      weeklyAttendance.days = dayCodes.map((dayOfWeek, offset) => {
        const d = new Date(monday);
        d.setUTCDate(monday.getUTCDate() + offset);
        const iso = isoOf(d);
        const row = byDate.get(iso);
        const total = row ? Number(row.total) || 0 : 0;
        const present = row ? Number(row.present) || 0 : 0;
        return {
          dayOfWeek,
          date: iso,
          isToday: iso === req.temporalContext.today,
          total,
          present,
          rate: total ? Math.round((present / total) * 100) : null,
        };
      });
      weeklyAttendance.total = weeklyAttendance.days.reduce((s, d) => s + d.total, 0);
      weeklyAttendance.present = weeklyAttendance.days.reduce((s, d) => s + d.present, 0);
      weeklyAttendance.rate = weeklyAttendance.total
        ? Math.round((weeklyAttendance.present / weeklyAttendance.total) * 100)
        : 0;
    }

    // Payments analytics per class/stream (scoped JS aggregation over the
    // term's payments joined to scoped enrollments).
    const paymentsAnalytics = { byClass: [], byStream: [] };
    let paymentRoster = [];
    if (canViewFees) {
      const [paymentRows, enrollmentScopeRows] = await Promise.all([
        RemedialPayment.findAll({
          where: paymentWhere,
          attributes: ['student_id', 'amount_paid_kes'],
          raw: true,
        }),
        StudentEnrollment.findAll({
          where: enrollmentWhere,
          attributes: ['student_id', 'grade_level_id', 'stream_id', 'section_id'],
          raw: true,
        }),
      ]);
      const enrollmentByStudentId = new Map();
      enrollmentScopeRows.forEach((row) => {
        const key = Number(row.student_id);
        if (!enrollmentByStudentId.has(key)) enrollmentByStudentId.set(key, row);
      });
      const gradeIds = [...new Set(enrollmentScopeRows.map((r) => Number(r.grade_level_id)).filter(Boolean))];
      const streamIds = [...new Set(enrollmentScopeRows.map((r) => Number(r.stream_id)).filter(Boolean))];
      const [payGrades, payStreams] = await Promise.all([
        GradeLevel.findAll({ where: { id: { [Op.in]: gradeIds.length ? gradeIds : [-1] } }, attributes: ['id', 'name', 'section_id'], raw: true }),
        Stream.findAll({ where: { id: { [Op.in]: streamIds.length ? streamIds : [-1] } }, attributes: ['id', 'name', 'code', 'grade_level_id'], raw: true }),
      ]);
      const payGradesById = new Map(payGrades.map((r) => [Number(r.id), r]));
      const payStreamsById = new Map(payStreams.map((r) => [Number(r.id), r]));
      const aggregatePayments = (keyFn, nameFn) => {
        const studentCounts = new Map();
        for (const enrollment of enrollmentScopeRows) {
          const key = keyFn(enrollment);
          if (key) studentCounts.set(key, (studentCounts.get(key) || 0) + 1);
        }
        const map = new Map();
        for (const payment of paymentRows) {
          const enrollment = enrollmentByStudentId.get(Number(payment.student_id));
          if (!enrollment) continue;
          const key = keyFn(enrollment);
          if (!key) continue;
          const entry = map.get(key) || { ...nameFn(enrollment), totalCollectedKes: 0, paymentsCount: 0, studentCount: studentCounts.get(key) || 0 };
          entry.totalCollectedKes += Number(payment.amount_paid_kes) || 0;
          entry.paymentsCount += 1;
          map.set(key, entry);
        }
        // Include streams/classes with students but no payments yet.
        for (const [key, studentCount] of studentCounts.entries()) {
          if (!map.has(key)) {
            const enrollment = enrollmentScopeRows.find((row) => String(keyFn(row)) === String(key));
            if (enrollment) map.set(key, { ...nameFn(enrollment), totalCollectedKes: 0, paymentsCount: 0, studentCount });
          }
        }
        return [...map.values()].sort((a, b) => b.totalCollectedKes - a.totalCollectedKes);
      };
      paymentsAnalytics.byClass = aggregatePayments(
        (e) => e.grade_level_id,
        (e) => ({
          gradeLevelId: Number(e.grade_level_id),
          sectionId: Number(payGradesById.get(Number(e.grade_level_id))?.section_id || e.section_id),
          name: payGradesById.get(Number(e.grade_level_id))?.name || 'Class',
        })
      );
      paymentsAnalytics.byStream = aggregatePayments(
        (e) => e.stream_id,
        (e) => {
          const stream = payStreamsById.get(Number(e.stream_id));
          return {
            streamId: Number(e.stream_id),
            gradeLevelId: Number(stream?.grade_level_id || e.grade_level_id),
            sectionId: Number(payGradesById.get(Number(stream?.grade_level_id || e.grade_level_id))?.section_id || e.section_id),
            name: stream ? `${stream.code || stream.name}` : 'Stream',
            className: payGradesById.get(Number(stream?.grade_level_id || e.grade_level_id))?.name || '',
          };
        }
      );

      // Per-student payment roster for the scoped enrollments: every student
      // in scope with fee, paid total, balance and payment status, so the
      // clerk can filter paid / not paid / incomplete per stream.
      const paidByStudentId = new Map();
      for (const payment of paymentRows) {
        const key = Number(payment.student_id);
        paidByStudentId.set(key, (paidByStudentId.get(key) || 0) + (Number(payment.amount_paid_kes) || 0));
      }
      const rosterStudentIds = [...new Set(enrollmentScopeRows.map((r) => Number(r.student_id)).filter(Boolean))];
      const rosterStudents = rosterStudentIds.length
        ? await Student.findAll({
          where: { id: { [Op.in]: rosterStudentIds } },
          attributes: ['id', 'admission_number', 'full_name'],
          raw: true,
        })
        : [];
      const rosterStudentsById = new Map(rosterStudents.map((r) => [Number(r.id), r]));
      const feeByGradeId = new Map(feeStructures.map((fee) => [Number(fee.grade_level_id), Number(fee.amount_kes)]));
      const schoolwideFeeAmount = feeStructures.length ? Number(feeStructures[0].amount_kes) : null;
      paymentRoster = enrollmentScopeRows
        .filter((enrollment, index, rows) => rows.findIndex((r) => Number(r.student_id) === Number(enrollment.student_id)) === index)
        .map((enrollment) => {
          const studentId = Number(enrollment.student_id);
          const paidKes = paidByStudentId.get(studentId) || 0;
          const feeAmountKes = feeByGradeId.has(Number(enrollment.grade_level_id))
            ? feeByGradeId.get(Number(enrollment.grade_level_id))
            : schoolwideFeeAmount;
          const balanceKes = feeAmountKes === null ? null : Math.max(feeAmountKes - paidKes, 0);
          const status = feeAmountKes !== null && paidKes >= feeAmountKes && feeAmountKes > 0
            ? 'PAID'
            : paidKes > 0
              ? 'PARTIAL'
              : 'UNPAID';
          return {
            studentId,
            admissionNumber: rosterStudentsById.get(studentId)?.admission_number || '',
            fullName: rosterStudentsById.get(studentId)?.full_name || 'Student',
            sectionId: Number(enrollment.section_id),
            gradeLevelId: Number(enrollment.grade_level_id),
            streamId: Number(enrollment.stream_id),
            feeAmountKes,
            paidKes,
            balanceKes,
            status,
          };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
    }

    // Headline metrics shared with the Analytics page (single source of
    // truth in analyticsService; scoped with this dashboard's wheres).
    const statusSlotWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
      ...attendanceSlotWhere,
    };
    const sharedScopes = { enrollmentWhere, attendanceWhere, paymentWhere, feeWhere, attendanceSlotWhere, statusSlotWhere };
    const [activeStudentsCount, feeMapForStats] = await Promise.all([
      analyticsService.activeStudentCount(sharedScopes, canViewLearnerData, req.user.activeRole),
      analyticsService.feeMap(sharedScopes, canViewFees),
    ]);
    const expectedCollectedKes = canViewFees
      ? await analyticsService.expectedKes(sharedScopes, feeMapForStats, canViewFees)
      : 0;
    const todayAttendance = canViewAttendance && req.temporalContext.today
      ? await analyticsService.teacherAttendanceTotals(
        { ...sharedScopes, statusRecordWhere: { scheduled_date: req.temporalContext.today } },
        true,
      )
      : null;
    let totalStaffCount = null;
    if (req.user.userType === 'STAFF' || req.user.user_type === 'STAFF') {
      const { UserSection } = require('../../database/models');
      totalStaffCount = await User.count({
        where: { user_type: 'STAFF', is_active: true },
        include: scope?.isUnrestricted
          ? []
          : [{
            model: UserSection,
            as: 'userSections',
            where: { section_id: { [Op.in]: (scope?.sectionIds || []).map(Number).filter((id) => id > 0).length ? scope.sectionIds : [-1] } },
            attributes: [],
            required: true,
          }],
        distinct: true,
      });
    }

    return res.json({
      success: true,
      data: {
        temporalContext: req.temporalContext,
        assignmentHeading,
        stats: {
          studentsCount,
          teachersCount,
          parentsCount,
          timetableSlotCount: timetableSlots.length,
          attendanceRecordsCount,
          presentCount,
          absentCount,
          ...(canViewLearnerData ? { activeStudentsCount } : {}),
          ...(totalStaffCount != null ? { totalStaffCount } : {}),
          ...(canViewAttendance && todayAttendance ? { todayAttendance } : {}),
          ...(canViewFees ? { totalCollectedKes, paymentsCount, expectedCollectedKes, outstandingKes: Math.max(expectedCollectedKes - (totalCollectedKes || 0), 0) } : {}),
        },
        attendanceAnalytics,
        weeklyAttendance,
        ...(canViewFees ? { paymentsAnalytics } : {}),
        timetableSlots,
        attendances,
        ...(streamAttendanceRates ? { streamAttendanceRates } : {}),
        ...(canViewFees ? { feeStructures, payments, paymentRoster } : {}),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function markAttendance(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext;
    const { timetableSlotId, studentId, attendanceDate, status, remarks } = req.body;
    const scope = req.authScope;
    const slot = await TimetableSlot.findOne({
      where: {
        id: timetableSlotId,
        academic_year_id: academicYearId,
        term_id: termId,
        ...(req.temporalContext.sectionId
          ? { section_id: req.temporalContext.sectionId }
          : {}),
      },
    });
    if (!slot) {
      return next(new AppError('Timetable slot not found for the current term', 404, 'SLOT_NOT_FOUND'));
    }
    if (scope && !scope.isUnrestricted) {
      const allowed =
        (!scope.sectionIds?.length || scope.sectionIds.includes(slot.section_id)) &&
        (!scope.gradeLevelIds?.length || scope.gradeLevelIds.includes(slot.grade_level_id)) &&
        (!scope.streamIds?.length ||
          (slot.stream_id
            ? scope.streamIds.includes(slot.stream_id)
            : scope.gradeLevelIds?.includes(slot.grade_level_id))) &&
        (!scope.subjectIds?.length || scope.subjectIds.includes(slot.subject_id)) &&
        (req.user.activeRole !== 'teacher' || slot.teacher_id === req.user.id);
      if (!allowed) {
        return next(new AppError('You cannot mark attendance for this class', 403, 'SCOPE_FORBIDDEN'));
      }

      const enrollmentWhere = {
        student_id: studentId,
        academic_year_id: academicYearId,
        term_id: termId,
        section_id: slot.section_id,
        grade_level_id: slot.grade_level_id,
        ...(slot.stream_id
          ? { stream_id: slot.stream_id }
          : scope?.streamIds?.length
            ? { stream_id: { [Op.in]: scope.streamIds } }
            : {}),
      };
      const enrollment = await StudentEnrollment.findOne({
        where: enrollmentWhere,
      });
      if (!enrollment) {
        return next(new AppError('Student is not enrolled in this class for the current term', 404, 'ENROLLMENT_NOT_FOUND'));
      }
    }
    if (!slot.subject_id || !slot.teacher_id) {
      return next(new AppError('Assign both a subject and teacher before marking attendance', 409, 'SLOT_ASSIGNMENT_INCOMPLETE'));
    }

    const [record, created] = await LessonAttendance.upsert(
      {
        academic_year_id: academicYearId,
        term_id: termId,
        timetable_slot_id: timetableSlotId,
        student_id: studentId,
        attendance_date: attendanceDate,
        status: status || 'PRESENT',
        marked_by: req.user.id,
        remarks: remarks || null,
      },
      { returning: true }
    );

    return res.status(created ? 201 : 200).json({ success: true, data: record });
  } catch (err) {
    return next(err);
  }
}

async function searchPaymentStudents(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext;
    const scope = req.authScope;
    const searchTerm = String(req.query.search || '').trim().replace(/[%_\\]/g, '\\$&');
    if (!searchTerm) {
      return res.json({ success: true, data: [] });
    }

    const enrollmentWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
      enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] },
    };
    if (scope && !scope.isUnrestricted) {
      if (scope.streamIds?.length) enrollmentWhere.stream_id = { [Op.in]: scope.streamIds };
      if (scope.gradeLevelIds?.length) enrollmentWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
      if (scope.sectionIds?.length) enrollmentWhere.section_id = { [Op.in]: scope.sectionIds };
    }
    if (req.temporalContext.sectionId) {
      enrollmentWhere.section_id = req.temporalContext.sectionId;
    }

    const enrollments = await StudentEnrollment.findAll({
      where: enrollmentWhere,
      include: [
        {
          model: Student,
          as: 'student',
          where: {
            [Op.or]: [
              { full_name: { [Op.like]: `%${searchTerm}%` } },
              { admission_number: { [Op.like]: `%${searchTerm}%` } },
            ],
          },
          attributes: ['id', 'full_name', 'admission_number'],
        },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
        { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
      ],
      order: [[{ model: Student, as: 'student' }, 'full_name', 'ASC']],
      limit: 20,
    });

    const students = enrollments.map((enrollment) => ({
      enrollmentId: enrollment.id,
      studentId: enrollment.student_id,
      full_name: enrollment.student?.full_name,
      admission_number: enrollment.student?.admission_number,
      gradeLevel: enrollment.gradeLevel,
      stream: enrollment.stream,
    }));
    return res.json({ success: true, data: students });
  } catch (err) {
    return next(err);
  }
}

async function recordPayment(req, res, next) {
  try {
    if (['class_teacher', 'academic_chair'].includes(req.user.activeRole)) {
      return next(new AppError('Class teachers and academic chairs can only view payments and submit claims', 403, 'PAYMENT_MANAGE_FORBIDDEN'));
    }
    const { academicYearId, termId } = req.temporalContext;
    const studentId = Number(req.body.studentId);
    const amountPaidKes = Number(req.body.amountPaidKes);
    const paymentMethod = req.body.paymentMethod || 'CASH';
    const referenceCode = req.body.referenceCode ? String(req.body.referenceCode).trim() : null;
    const scope = req.authScope;

    if (!Number.isInteger(studentId) || studentId < 1) {
      return next(new AppError('Select a student for this payment', 400, 'INVALID_STUDENT'));
    }
    if (!Number.isFinite(amountPaidKes) || amountPaidKes <= 0) {
      return next(new AppError('Enter a valid payment amount', 400, 'INVALID_AMOUNT'));
    }
    if (paymentMethod !== 'CASH') {
      return next(new AppError('Only cash payments are accepted for now', 400, 'INVALID_PAYMENT_METHOD'));
    }

    const enrollmentWhere = {
        student_id: studentId,
        academic_year_id: academicYearId,
        term_id: termId,
      };
    if (scope && !scope.isUnrestricted) {
      if (scope.streamIds?.length) {
        enrollmentWhere.stream_id = { [Op.in]: scope.streamIds };
      }
      if (scope.gradeLevelIds?.length) {
        enrollmentWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
      }
      if (scope.sectionIds?.length) {
        enrollmentWhere.section_id = { [Op.in]: scope.sectionIds };
      }
    }
    if (req.temporalContext.sectionId) {
      enrollmentWhere.section_id = req.temporalContext.sectionId;
    }
    const enrollment = await StudentEnrollment.findOne({ where: enrollmentWhere });
    if (!enrollment) {
      return next(new AppError('Student is outside your assigned class', 403, 'SCOPE_FORBIDDEN'));
    }

    async function findFeeForTerm(yearId, termIdForFee) {
      return RemedialFeeStructure.findOne({
        where: {
          academic_year_id: yearId,
          term_id: termIdForFee,
          grade_level_id: enrollment.grade_level_id,
        },
        attributes: ['amount_kes'],
      }) || RemedialFeeStructure.findOne({
        // Schoolwide fallback: the same amount applies to every class.
        where: {
          academic_year_id: yearId,
          term_id: termIdForFee,
        },
        attributes: ['amount_kes'],
      });
    }

    async function findNextTerm() {
      const currentTerm = await Term.findByPk(termId, { attributes: ['term_number', 'academic_year_id'] });
      const currentYear = await AcademicYear.findByPk(academicYearId, { attributes: ['year_number'] });
      if (!currentTerm || !currentYear) return null;
      const laterThisYear = await Term.findOne({
        where: {
          academic_year_id: academicYearId,
          term_number: { [Op.gt]: currentTerm.term_number },
        },
        order: [['term_number', 'ASC']],
      });
      if (laterThisYear) return laterThisYear;
      const followingYear = await AcademicYear.findOne({
        where: { year_number: currentYear.year_number + 1 },
        attributes: ['id'],
      });
      if (!followingYear) return null;
      return Term.findOne({
        where: { academic_year_id: followingYear.id },
        order: [['term_number', 'ASC']],
      });
    }

    // Allocate the payment: incomplete balances stay in the current term
    // and simply reduce; once this term's fee is fully paid, further
    // payments roll over to the next configured term.
    const currentFee = await findFeeForTerm(academicYearId, termId);
    const currentFeeAmount = currentFee ? Number(currentFee.amount_kes) : null;
    const paidBeforeKes = Number(await RemedialPayment.sum('amount_paid_kes', {
      where: {
        academic_year_id: academicYearId,
        term_id: termId,
        student_id: studentId,
      },
    })) || 0;

    const allocations = [];
    if (currentFeeAmount !== null && paidBeforeKes >= currentFeeAmount) {
      const nextTerm = await findNextTerm();
      if (!nextTerm) {
        return next(new AppError('This student has already completed this term fee and no next term is configured', 409, 'PAYMENT_ALREADY_COMPLETED'));
      }
      allocations.push({
        academicYearId: nextTerm.academic_year_id,
        termId: nextTerm.id,
        amountKes: amountPaidKes,
      });
    } else if (currentFeeAmount !== null && paidBeforeKes + amountPaidKes > currentFeeAmount) {
      const remainingKes = currentFeeAmount - paidBeforeKes;
      allocations.push({ academicYearId, termId, amountKes: remainingKes });
      const excessKes = amountPaidKes - remainingKes;
      const nextTerm = excessKes > 0 ? await findNextTerm() : null;
      if (nextTerm && excessKes > 0) {
        allocations.push({
          academicYearId: nextTerm.academic_year_id,
          termId: nextTerm.id,
          amountKes: excessKes,
        });
      } else {
        allocations[0].amountKes += excessKes;
      }
    } else {
      allocations.push({ academicYearId, termId, amountKes: amountPaidKes });
    }

    const baseReference = referenceCode || `CASH-${studentId}-${Date.now().toString(36).toUpperCase()}`;
    const createdPayments = [];
    try {
      for (let index = 0; index < allocations.length; index += 1) {
        const allocation = allocations[index];
        // eslint-disable-next-line no-await-in-loop
        createdPayments.push(await RemedialPayment.create({
          academic_year_id: allocation.academicYearId,
          term_id: allocation.termId,
          student_id: studentId,
          amount_paid_kes: allocation.amountKes,
          payment_method: paymentMethod,
          reference_code: allocations.length > 1 ? `${baseReference}-${index + 1}` : baseReference,
          paid_at: new Date(),
          recorded_by: req.user.id,
        }));
      }
    } catch (err) {
      if (err.name === 'SequelizeUniqueConstraintError') {
        return next(new AppError('A payment with this reference number already exists', 409, 'DUPLICATE_REFERENCE'));
      }
      throw err;
    }
    const payment = createdPayments[0];

    const allocationDetails = [];
    for (const allocation of allocations) {
      // eslint-disable-next-line no-await-in-loop
      const [allocationFee, allocationTotal, allocationTerm] = await Promise.all([
        findFeeForTerm(allocation.academicYearId, allocation.termId),
        RemedialPayment.sum('amount_paid_kes', {
          where: {
            academic_year_id: allocation.academicYearId,
            term_id: allocation.termId,
            student_id: studentId,
          },
        }),
        Term.findByPk(allocation.termId, { attributes: ['name', 'term_number'] }),
      ]);
      const allocationConfigured = allocationFee ? Number(allocationFee.amount_kes) : null;
      const allocationTotalPaid = Number(allocationTotal) || 0;
      allocationDetails.push({
        academicYearId: allocation.academicYearId,
        termId: allocation.termId,
        termName: allocationTerm?.name || null,
        amountKes: allocation.amountKes,
        configuredAmountKes: allocationConfigured,
        totalPaidKes: allocationTotalPaid,
        balanceKes: allocationConfigured === null
          ? null
          : Math.max(allocationConfigured - allocationTotalPaid, 0),
      });
    }
    const primaryAllocation = allocationDetails[0];
    const paymentPlain = payment.get({ plain: true });

    return res.status(201).json({
      success: true,
      data: {
        ...paymentPlain,
        configuredAmountKes: primaryAllocation.configuredAmountKes,
        totalPaidKes: primaryAllocation.totalPaidKes,
        balanceKes: primaryAllocation.balanceKes,
        receipt: {
          referenceCode: paymentPlain.reference_code,
          studentId,
          amountPaidKes,
          totalPaidKes: primaryAllocation.totalPaidKes,
          configuredAmountKes: primaryAllocation.configuredAmountKes,
          balanceKes: primaryAllocation.balanceKes,
          paymentMethod,
          paidAt: paymentPlain.paid_at,
          allocations: allocationDetails,
          appliedToNextTerm: allocationDetails.some((a) => a.termId !== termId),
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listFeeStructures(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext;
    const where = { academic_year_id: academicYearId, term_id: termId };
    if (req.temporalContext.sectionId) where.section_id = req.temporalContext.sectionId;
    const feeStructures = await RemedialFeeStructure.findAll({
      where,
      include: [
        { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name'] },
      ],
      order: [['grade_level_id', 'ASC']],
    });
    return res.json({ success: true, data: feeStructures });
  } catch (err) {
    return next(err);
  }
}

async function saveFeeStructure(req, res, next) {
  try {
    // The remedial fee is schoolwide: one amount for every class, set only
    // by an admin/superadmin who is assigned to all sections.
    const allSectionIds = (await Section.findAll({ attributes: ['id'] })).map((s) => Number(s.id));
    const accessIds = (req.authScope?.sectionAccessIds || []).map(Number);
    const coversAllSections = req.user.activeRole === 'superadmin'
      || (allSectionIds.length > 0 && allSectionIds.every((id) => accessIds.includes(id)));
    if (!['admin', 'superadmin'].includes(req.user.activeRole) || !coversAllSections) {
      return next(new AppError('Only an admin assigned to both sections can set the schoolwide remedial fee', 403, 'FEE_ADMIN_ONLY'));
    }
    const { academicYearId, termId } = req.temporalContext;
    const amountKes = Number(req.body.amountKes);
    if (!Number.isFinite(amountKes) || amountKes <= 0) {
      return next(new AppError('Enter a valid fee amount', 400, 'INVALID_AMOUNT'));
    }
    const grades = await GradeLevel.findAll({ attributes: ['id', 'section_id'] });
    if (!grades.length) {
      return next(new AppError('No classes are configured for this fee', 400, 'INVALID_GRADE'));
    }
    const feeStructure = await sequelize.transaction(async (transaction) => {
      let saved = null;
      for (const grade of grades) {
        // eslint-disable-next-line no-await-in-loop
        const [row] = await RemedialFeeStructure.upsert({
          academic_year_id: academicYearId,
          term_id: termId,
          section_id: grade.section_id,
          grade_level_id: grade.id,
          amount_kes: amountKes,
          description: req.body.description ? String(req.body.description).trim() : null,
        }, { conflictFields: ['academic_year_id', 'term_id', 'grade_level_id'], transaction });
        if (!saved) saved = row;
      }
      return saved;
    });
    const feeStructures = await RemedialFeeStructure.findAll({
      where: { academic_year_id: academicYearId, term_id: termId },
      include: [
        { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name'] },
      ],
      order: [['grade_level_id', 'ASC']],
    });
    return res.json({ success: true, data: feeStructures[0] || feeStructure, feeStructures });
  } catch (err) {
    return next(err);
  }
}

async function submitClaim(req, res, next) {
  try {
    await RemedialClaim.sync();
    if (!['class_teacher', 'academic_chair', 'admin', 'superadmin'].includes(req.user.activeRole)) {
      return next(new AppError('Only class teachers and academic chairs can submit remedial claims', 403, 'CLAIM_ROLE_ONLY'));
    }
    const { academicYearId, termId } = req.temporalContext;
    if (!academicYearId || !termId) {
      return next(new AppError('Select an academic year and term', 400, 'TERM_REQUIRED'));
    }
    const amountKes = Number(req.body.amountKes);
    const description = String(req.body.description || '').trim();
    if (!Number.isFinite(amountKes) || amountKes <= 0) {
      return next(new AppError('Enter a valid claim amount', 400, 'INVALID_AMOUNT'));
    }
    if (!description) {
      return next(new AppError('Describe what this claim is for', 400, 'MISSING_DESCRIPTION'));
    }
    const claim = await RemedialClaim.create({
      academic_year_id: academicYearId,
      term_id: termId,
      submitted_by: req.user.id,
      amount_kes: amountKes,
      description,
    });
    return res.status(201).json({ success: true, data: claim });
  } catch (err) {
    return next(err);
  }
}

async function listClaims(req, res, next) {
  try {
    await RemedialClaim.sync();
    const { academicYearId, termId } = req.temporalContext;
    const where = {};
    if (academicYearId) where.academic_year_id = academicYearId;
    if (termId) where.term_id = termId;
    const isAdmin = ['admin', 'superadmin'].includes(req.user.activeRole);
    if (!isAdmin) where.submitted_by = req.user.id;
    const claims = await RemedialClaim.findAll({
      where,
      include: [{ model: User, as: 'submittedBy', attributes: ['id', 'full_name', 'staff_number'] }],
      order: [['created_at', 'DESC']],
      limit: 200,
    });
    return res.json({ success: true, data: claims });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboardData,
  searchPaymentStudents,
  markAttendance,
  recordPayment,
  listFeeStructures,
  saveFeeStructure,
  submitClaim,
  listClaims,
};
