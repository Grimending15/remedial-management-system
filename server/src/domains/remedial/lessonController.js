const { Op } = require('sequelize');
const {
  sequelize,
  Term,
  GradeLevel,
  LessonAttendance,
  LessonStatusRecord,
  LessonTimeConfig,
  LessonTemplate,
  Period,
  Role,
  Section,
  Stream,
  Subject,
  TeacherSubjectAssignment,
  TeacherNotification,
  TimetableSession,
  TimetableSlot,
  User,
  UserSection,
  UserRole,
  StudentEnrollment,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const { removeTimetableHistory } = require('./timetableCleanup');

const DAYS = new Set(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
const LESSON_NAMES = ['Morning Preps', 'Evening Preps'];
const STATUSES = new Set(['ATTENDED', 'MISSED', 'MAKEUP']);
const SCHOOL_TIME_ZONE = 'Africa/Nairobi';

function getSchoolTodayIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function computeTermWeeksServer(startDate, endDate) {
  const parse = (value) => {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  };
  const format = (d) => d.toISOString().slice(0, 10);
  const start = parse(startDate);
  const end = parse(endDate);
  if (!start || !end || end < start) return [];
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const weeks = [];
  let weekNumber = 1;
  for (let cursor = new Date(firstSunday); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    const weekEnd = new Date(cursor);
    weekEnd.setUTCDate(cursor.getUTCDate() + 6);
    const clippedStart = cursor < start ? start : cursor;
    const clippedEnd = weekEnd > end ? end : weekEnd;
    weeks.push({
      weekNumber,
      startDate: format(clippedStart),
      endDate: format(clippedEnd),
      weekStartDate: format(cursor),
      weekEndDate: format(weekEnd),
    });
    weekNumber += 1;
  }
  return weeks;
}

function resolveWeekScope({ termStartDate, termEndDate, weekNumberParam, dateParam }) {
  const todayIso = getSchoolTodayIso();
  const weeks = computeTermWeeksServer(termStartDate, termEndDate);
  if (weeks.length > 0) {
    if (weekNumberParam !== undefined && weekNumberParam !== null && weekNumberParam !== '') {
      const requested = Number(weekNumberParam);
      if (!Number.isInteger(requested) || requested < 1) {
        throw new AppError('Enter a valid week number', 400, 'INVALID_WEEK');
      }
      const matched = weeks.find((w) => w.weekNumber === requested);
      if (matched) {
        return { ...matched, totalWeeks: weeks.length };
      }
      const clamped = requested > weeks.length ? weeks[weeks.length - 1] : weeks[0];
      return { ...clamped, totalWeeks: weeks.length };
    }
    const targetIso = dateParam || todayIso;
    const byDate = weeks.find((w) => targetIso >= w.weekStartDate && targetIso <= w.weekEndDate);
    if (byDate) {
      return { ...byDate, totalWeeks: weeks.length };
    }
    const fallback = targetIso < weeks[0].weekStartDate ? weeks[0] : weeks[weeks.length - 1];
    return { ...fallback, totalWeeks: weeks.length };
  }
  const anchorIso = dateParam || todayIso;
  const match = String(anchorIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const anchorDate = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  const sun = new Date(anchorDate);
  sun.setUTCDate(anchorDate.getUTCDate() - anchorDate.getUTCDay());
  const sat = new Date(sun);
  sat.setUTCDate(sun.getUTCDate() + 6);
  const startIso = sun.toISOString().slice(0, 10);
  const endIso = sat.toISOString().slice(0, 10);
  return {
    weekNumber: weekNumberParam ? Number(weekNumberParam) || 1 : 1,
    startDate: startIso,
    endDate: endIso,
    weekStartDate: startIso,
    weekEndDate: endIso,
    totalWeeks: 1,
  };
}

function validId(value, label) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError(`Select a valid ${label}`, 400, 'INVALID_ID');
  }
  return id;
}

function validateTime(value, label) {
  const time = String(value || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) {
    throw new AppError(`Enter a valid ${label}`, 400, 'INVALID_TIME');
  }
  return time.length === 5 ? `${time}:00` : time;
}

const DEFAULT_LESSON_TIMES_BY_SECTION_CODE = {
  PRIMARY: {
    'Morning Preps': { startTime: '07:00', endTime: '08:00' },
    'Evening Preps': { startTime: '16:00', endTime: '17:00' },
  },
  JSS: {
    'Morning Preps': { startTime: '06:30', endTime: '07:30' },
    'Evening Preps': { startTime: '18:00', endTime: '19:00' },
  },
};

function isLessonTimeConfigAdmin(req) {
  return ['admin', 'superadmin'].includes(req.user?.activeRole);
}

async function getOrCreateLessonTimeConfig(lessonName, sectionId, transaction = null) {
  await LessonTimeConfig.sync();
  let config = await LessonTimeConfig.findOne({
    where: { lesson_name: lessonName, section_id: sectionId },
    transaction,
  });
  if (!config) {
    const section = await Section.findByPk(sectionId, { attributes: ['code'], transaction });
    const defaults = DEFAULT_LESSON_TIMES_BY_SECTION_CODE[section?.code]?.[lessonName]
      || { startTime: '07:00', endTime: '08:00' };
    config = await LessonTimeConfig.create({
      lesson_name: lessonName,
      section_id: sectionId,
      start_time: defaults.startTime,
      end_time: defaults.endTime,
    }, { transaction });
  }
  return config;
}

async function loadLessonTimeConfigs(transaction = null, onlySectionIds = null) {
  const allSections = await Section.findAll({ attributes: ['id', 'code', 'name'], order: [['id', 'ASC']], transaction });
  const sections = onlySectionIds
    ? allSections.filter((section) => onlySectionIds.map(Number).includes(Number(section.id)))
    : allSections;
  const configs = [];
  for (const section of sections) {
    for (const lessonName of LESSON_NAMES) {
      // eslint-disable-next-line no-await-in-loop
      const config = await getOrCreateLessonTimeConfig(lessonName, section.id, transaction);
      configs.push({
        name: config.lesson_name,
        sectionId: section.id,
        sectionName: section.name,
        sectionCode: section.code,
        startTime: String(config.start_time).slice(0, 5),
        endTime: String(config.end_time).slice(0, 5),
      });
    }
  }
  return configs;
}

async function getLessonTimes(req, res, next) {
  try {
    // Only the selected section's configs are returned when a section is
    // chosen; with none chosen, only the user's assigned sections.
    const selected = req.temporalContext?.sectionId || req.authScope?.selectedSectionId;
    const visibleSectionIds = selected
      ? [Number(selected)]
      : ((req.authScope?.sectionAccessIds || []).map(Number).filter((id) => id > 0) || null);
    const lessonTimes = await loadLessonTimeConfigs(null, visibleSectionIds && visibleSectionIds.length ? visibleSectionIds : null);
    return res.json({
      success: true,
      data: { lessonTimes, canConfigureTimes: isLessonTimeConfigAdmin(req) },
    });
  } catch (error) {
    return next(error);
  }
}

async function updateLessonTimes(req, res, next) {
  try {
    if (!isLessonTimeConfigAdmin(req)) {
      throw new AppError('Only administrators can configure prep times', 403, 'LESSON_TIME_ADMIN_ONLY');
    }
    const entries = Array.isArray(req.body?.lessonTimes)
      ? req.body.lessonTimes
      : [req.body || {}];
    await LessonTimeConfig.sync();
    for (const entry of entries) {
      const lessonName = LESSON_NAMES.find(
        (candidate) => candidate.toLowerCase() === String(entry.name || '').trim().toLowerCase()
      );
      if (!lessonName) {
        throw new AppError('Select Morning Preps or Evening Preps', 400, 'INVALID_SESSION_NAME');
      }
      const startTime = validateTime(entry.startTime, 'start time');
      const endTime = validateTime(entry.endTime, 'end time');
      if (startTime >= endTime) {
        throw new AppError('Session end time must be after its start time', 400, 'INVALID_SESSION_TIME');
      }
      // Entries are per-section; without a sectionId the time applies to all
      // sections the admin is assigned to (and, when a section is selected
      // in the UI, only that section).
      const selectedSection = req.temporalContext?.sectionId || req.authScope?.selectedSectionId;
      const allowedSectionIds = selectedSection
        ? [Number(selectedSection)]
        : ((req.authScope?.sectionAccessIds || []).map(Number).filter((id) => id > 0) || null);
      let sectionIds = entry.sectionId ? [Number(entry.sectionId)] : null;
      if (sectionIds && allowedSectionIds && !sectionIds.every((id) => allowedSectionIds.includes(id))) {
        throw new AppError('You can only configure prep times for your assigned section', 403, 'SECTION_OUT_OF_SCOPE');
      }
      if (sectionIds) {
        const sections = await Section.findAll({ where: { id: sectionIds }, attributes: ['id'] });
        if (sections.length !== sectionIds.length) {
          throw new AppError('Selected section not found', 404, 'SECTION_NOT_FOUND');
        }
      } else {
        sectionIds = allowedSectionIds && allowedSectionIds.length
          ? allowedSectionIds
          : (await Section.findAll({ attributes: ['id'] })).map((s) => s.id);
      }
      for (const sectionId of sectionIds) {
        // eslint-disable-next-line no-await-in-loop
        const config = await getOrCreateLessonTimeConfig(lessonName, sectionId);
        // eslint-disable-next-line no-await-in-loop
        await config.update({ start_time: startTime, end_time: endTime });
      }
    }
    const selectedForReload = req.temporalContext?.sectionId || req.authScope?.selectedSectionId;
    const lessonTimes = await loadLessonTimeConfigs(
      null,
      selectedForReload ? [Number(selectedForReload)] : null
    );
    return res.json({ success: true, data: { lessonTimes, canConfigureTimes: true } });
  } catch (error) {
    return next(error);
  }
}

function getSectionIds(req) {
  if (req.authScope?.selectedSectionId) return [Number(req.authScope.selectedSectionId)];
  if (!req.authScope || req.authScope.isUnrestricted) return null;
  return (req.authScope.sectionIds || []).map(Number).filter((id) => id > 0);
}

function addPanelHeadSubjectScope(where, req) {
  if (req.user.activeRole !== 'panel_head') return;
  const scopes = (req.authScope?.panelHeadScopes || []).filter(
    ({ sectionId }) =>
      !req.authScope?.selectedSectionId ||
      Number(req.authScope.selectedSectionId) === Number(sectionId)
  );
  const existingAnd = where[Op.and]
    ? Array.isArray(where[Op.and]) ? where[Op.and] : [where[Op.and]]
    : [];
  where[Op.and] = [
    ...existingAnd,
    {
      [Op.or]: scopes.length
        ? scopes.map(({ sectionId, subjectId }) => ({
            section_id: sectionId,
            subject_id: subjectId,
          }))
        : [{ section_id: -1, subject_id: -1 }],
    },
  ];
}

function assertSectionScope(req, sectionId) {
  const sectionIds = getSectionIds(req);
  if (sectionIds && !sectionIds.includes(Number(sectionId))) {
    throw new AppError('This section is outside your assigned scope', 403, 'SECTION_OUT_OF_SCOPE');
  }
}

function assertTemporalMatch(req, yearId, termId) {
  if (
    Number(req.temporalContext?.academicYearId) !== Number(yearId) ||
    Number(req.temporalContext?.termId) !== Number(termId)
  ) {
    throw new AppError('This record is outside the selected academic year and term', 403, 'TERM_OUT_OF_SCOPE');
  }
}

async function getVisibleSession(req, sessionId, transaction = null) {
  const session = await TimetableSession.findOne({
    where: { id: validId(sessionId, 'session') },
    include: [
      { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'section_id', 'name'] },
      { model: Stream, as: 'stream', attributes: ['id', 'name'] },
    ],
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!session) throw new AppError('Timetable session not found', 404, 'SESSION_NOT_FOUND');
  if (session.schedule_type !== 'CLASS' || session.stream_id) {
    throw new AppError('Legacy section-wide schedules are archived and cannot be changed', 409, 'LEGACY_SCHEDULE_ARCHIVED');
  }
  assertTemporalMatch(req, session.academic_year_id, session.term_id);
  assertSectionScope(req, session.section_id);
  if (!req.authScope?.isUnrestricted && req.authScope?.gradeLevelIds?.length &&
      !req.authScope.gradeLevelIds.map(Number).includes(Number(session.grade_level_id))) {
    throw new AppError('This class is outside your assigned scope', 403, 'CLASS_OUT_OF_SCOPE');
  }
  if (!req.authScope?.isUnrestricted && req.authScope?.streamIds?.length) {
    const streamInScope = await Stream.findOne({
      where: {
        grade_level_id: session.grade_level_id,
        id: { [Op.in]: req.authScope.streamIds },
      },
      attributes: ['id'],
      transaction,
    });
    if (!streamInScope) {
      throw new AppError('This class has no streams in your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
    }
  }
  return session;
}

async function getSessionWhere(req, { academicYearId, termId }) {
  const where = {
    academic_year_id: academicYearId,
    term_id: termId,
    schedule_type: 'CLASS',
  };
  const sectionIds = getSectionIds(req);
  if (sectionIds) where.section_id = { [Op.in]: sectionIds.length ? sectionIds : [-1] };
  if (!req.authScope?.isUnrestricted && req.authScope?.gradeLevelIds?.length) {
    where.grade_level_id = { [Op.in]: req.authScope.gradeLevelIds };
  }
  if (!req.authScope?.isUnrestricted && req.authScope?.streamIds?.length) {
    const streams = await Stream.findAll({
      where: { id: { [Op.in]: req.authScope.streamIds } },
      attributes: ['grade_level_id'],
    });
    let gradeLevelIds = [...new Set(streams.map((stream) => Number(stream.grade_level_id)))];
    if (req.authScope.gradeLevelIds?.length) {
      const allowedGradeIds = req.authScope.gradeLevelIds.map(Number);
      gradeLevelIds = gradeLevelIds.filter((id) => allowedGradeIds.includes(id));
    }
    where.grade_level_id = {
      [Op.in]: gradeLevelIds.length ? gradeLevelIds : [-1],
    };
  } else if (req.user.activeRole === 'teacher') {
    where.grade_level_id = { [Op.in]: [-1] };
  }
  return where;
}

function getLessonWhere(req) {
  const scope = req.authScope;
  const where = { stream_id: { [Op.ne]: null } };
  if (!scope || scope.isUnrestricted) return where;

  if (req.user.activeRole === 'teacher') where.teacher_id = req.user.id;
  if (scope.subjectIds?.length) where.subject_id = { [Op.in]: scope.subjectIds };
  if (scope.streamIds?.length) {
    where.stream_id = { [Op.in]: scope.streamIds };
  } else if (req.user.activeRole === 'class_teacher') {
    where.stream_id = { [Op.in]: [-1] };
  }
  return where;
}

async function applyStreamScope(where, scope) {
  if (!scope || scope.isUnrestricted) return;
  if (scope.streamIds?.length) {
    where.stream_id = { [Op.in]: scope.streamIds };
    return;
  }
  let gradeLevelIds = scope.gradeLevelIds || [];
  if (!gradeLevelIds.length && scope.sectionIds?.length) {
    const grades = await GradeLevel.findAll({
      where: { section_id: { [Op.in]: scope.sectionIds } },
      attributes: ['id'],
    });
    gradeLevelIds = grades.map((grade) => grade.id);
  }
  if (gradeLevelIds.length) {
    const streams = await Stream.findAll({
      where: { grade_level_id: { [Op.in]: gradeLevelIds } },
      attributes: ['id'],
    });
    where.stream_id = { [Op.in]: streams.length ? streams.map((stream) => stream.id) : [-1] };
    return;
  }
  where.stream_id = { [Op.in]: [-1] };
}

async function getParentGradeScope(req, academicYearId, termId) {
  if (req.user.userType !== 'PARENT' && req.user.user_type !== 'PARENT') return null;
  const studentIds = req.authScope?.studentIds || [];
  if (!studentIds.length) return { gradeLevelIds: [-1], streamIds: [-1] };
  const enrollments = await StudentEnrollment.findAll({
    where: {
      student_id: { [Op.in]: studentIds },
      academic_year_id: academicYearId,
      term_id: termId,
      enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] },
    },
    attributes: ['grade_level_id', 'stream_id', 'section_id'],
  });
  return {
    gradeLevelIds: [...new Set(enrollments.map((row) => row.grade_level_id))],
    streamIds: [...new Set(enrollments.map((row) => row.stream_id))],
    sectionIds: [...new Set(enrollments.map((row) => row.section_id))],
  };
}

async function listTimetable(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext;
    if (!academicYearId || !termId) {
      throw new AppError('Select an academic year and term', 400, 'TERM_REQUIRED');
    }
    const sessionWhere = await getSessionWhere(req, { academicYearId, termId });
    const lessonWhere = getLessonWhere(req);
    addPanelHeadSubjectScope(lessonWhere, req);
    const parentScope = await getParentGradeScope(req, academicYearId, termId);
    if (parentScope) {
      sessionWhere.grade_level_id = { [Op.in]: parentScope.gradeLevelIds.length ? parentScope.gradeLevelIds : [-1] };
      sessionWhere.section_id = { [Op.in]: parentScope.sectionIds.length ? parentScope.sectionIds : [-1] };
      lessonWhere.stream_id = { [Op.in]: parentScope.streamIds.length ? parentScope.streamIds : [-1] };
    }
    const visibleStreamIds = parentScope ? parentScope.streamIds : req.authScope?.streamIds;
    const dateParam = req.query.date ? String(req.query.date).slice(0, 10) : null;
    if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      throw new AppError('Enter a valid lesson date', 400, 'INVALID_DATE');
    }
    const termRow = await Term.findByPk(termId, {
      attributes: ['id', 'start_date', 'end_date', 'name'],
      raw: true,
    });
    const weekScope = resolveWeekScope({
      termStartDate: termRow?.start_date,
      termEndDate: termRow?.end_date,
      weekNumberParam: req.query.weekNumber,
      dateParam,
    });
    const date = dateParam || getSchoolTodayIso();

    if (weekScope?.weekNumber) {
      sessionWhere[Op.or] = [
        { week_number: null },
        { week_number: weekScope.weekNumber },
      ];
    }
    const sessions = await TimetableSession.findAll({
      where: sessionWhere,
      include: [
        { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
        { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
        {
          model: GradeLevel,
          as: 'gradeLevel',
          attributes: ['id', 'name', 'grade_number'],
          include: [{
            model: Stream,
            as: 'streams',
            attributes: ['id', 'name', 'code'],
            ...(Array.isArray(visibleStreamIds)
              ? { where: { id: { [Op.in]: visibleStreamIds.length ? visibleStreamIds : [-1] } }, required: false }
              : {}),
          }],
        },
        {
          model: TimetableSlot,
          as: 'lessons',
          where: lessonWhere,
          required: ['teacher', 'panel_head'].includes(req.user.activeRole) || Boolean(parentScope),
          include: [
            { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
            { model: Subject, as: 'subject', attributes: ['id', 'name', 'code'] },
            { model: User, as: 'teacher', attributes: ['id', 'full_name', 'staff_number'] },
          ],
        },
      ],
      order: [
        ['day_of_week', 'ASC'],
        ['start_time', 'ASC'],
        [{ model: GradeLevel, as: 'gradeLevel' }, 'grade_number', 'ASC'],
      ],
    });
    const timetableSlotIds = sessions.flatMap((session) =>
      (session.lessons || []).map((lesson) => lesson.id)
    );
    const statusRecordsBySlot = new Map();
    if (timetableSlotIds.length) {
      const statusWhere = { timetable_slot_id: { [Op.in]: timetableSlotIds } };
      if (weekScope?.weekStartDate && weekScope?.weekEndDate) {
        statusWhere.scheduled_date = {
          [Op.between]: [weekScope.weekStartDate, weekScope.weekEndDate],
        };
      }
      const statusRecords = await LessonStatusRecord.findAll({
        where: statusWhere,
        attributes: ['id', 'timetable_slot_id', 'scheduled_date', 'status', 'makeup_for_id', 'recorded_by', 'notes'],
        order: [['scheduled_date', 'DESC'], ['id', 'DESC']],
      });
      statusRecords.forEach((record) => {
        const slotId = Number(record.timetable_slot_id);
        const records = statusRecordsBySlot.get(slotId) || [];
        records.push(record);
        statusRecordsBySlot.set(slotId, records);
      });
      sessions.forEach((session) => {
        (session.lessons || []).forEach((lesson) => {
          lesson.setDataValue('statusRecords', statusRecordsBySlot.get(Number(lesson.id)) || []);
        });
      });
    }
    if (timetableSlotIds.length && req.resolvedPermissions?.includes('lessons.manage')) {
      const attendanceRows = await LessonAttendance.findAll({
          where: { timetable_slot_id: { [Op.in]: timetableSlotIds } },
          attributes: [
            'timetable_slot_id',
            [sequelize.fn('COUNT', sequelize.col('id')), 'record_count'],
          ],
          group: ['timetable_slot_id'],
          raw: true,
        });
      const attendanceCounts = new Map(attendanceRows.map((row) => [
        Number(row.timetable_slot_id),
        Number(row.record_count),
      ]));
      const statusCounts = new Map(
        Array.from(statusRecordsBySlot, ([slotId, records]) => [slotId, records.length])
      );
      sessions.forEach((session) => {
        (session.lessons || []).forEach((lesson) => {
          lesson.setDataValue('attendanceRecordCount', attendanceCounts.get(Number(lesson.id)) || 0);
          lesson.setDataValue('statusRecordCount', statusCounts.get(Number(lesson.id)) || 0);
        });
      });
    }
    const unassignedSubjectLessons = sessions.flatMap((session) =>
      (session.lessons || []).filter((lesson) => lesson.subject_id && !lesson.teacher_id)
    );
    if (unassignedSubjectLessons.length) {
      const assignmentSubjectIds = [...new Set(unassignedSubjectLessons.map((lesson) => Number(lesson.subject_id)))];
      const subjectAssignments = await TeacherSubjectAssignment.findAll({
        where: {
          subject_id: { [Op.in]: assignmentSubjectIds },
          academic_year_id: academicYearId,
          term_id: termId,
        },
        attributes: ['teacher_id', 'subject_id', 'grade_level_id', 'stream_id'],
        include: [{ model: User, as: 'teacher', attributes: ['id', 'full_name'] }],
      });
      const teachersByStreamKey = new Map();
      const teachersByClassKey = new Map();
      const rememberTeacher = (map, key, assignment) => {
        if (!map.has(key)) map.set(key, new Map());
        map.get(key).set(Number(assignment.teacher_id), assignment.teacher);
      };
      subjectAssignments.forEach((assignment) => {
        rememberTeacher(teachersByClassKey, `${assignment.subject_id}|${assignment.grade_level_id}`, assignment);
        if (assignment.stream_id) {
          rememberTeacher(
            teachersByStreamKey,
            `${assignment.subject_id}|${assignment.grade_level_id}|${assignment.stream_id}`,
            assignment
          );
        }
      });
      unassignedSubjectLessons.forEach((lesson) => {
        const streamTeachers = teachersByStreamKey.get(`${lesson.subject_id}|${lesson.grade_level_id}|${lesson.stream_id}`);
        const classTeachers = teachersByClassKey.get(`${lesson.subject_id}|${lesson.grade_level_id}`);
        const resolvedTeacher = streamTeachers?.size === 1
          ? [...streamTeachers.values()][0]
          : classTeachers?.size === 1
            ? [...classTeachers.values()][0]
            : null;
        if (resolvedTeacher) lesson.setDataValue('teacher', resolvedTeacher);
      });
    }
    const lessonPlans = sessions.length
      ? await LessonTemplate.findAll({
          where: { session_id: { [Op.in]: sessions.map((session) => session.id) } },
          order: [['name', 'ASC']],
        })
      : [];
    const plansBySession = new Map();
    lessonPlans.forEach((plan) => {
      const plansForSession = plansBySession.get(Number(plan.session_id)) || [];
      plansForSession.push(plan);
      plansBySession.set(Number(plan.session_id), plansForSession);
    });
    for (const session of sessions) {
      const plans = plansBySession.get(Number(session.id)) || [];
      plans.forEach((plan) => {
        plan.setDataValue(
          'assignments',
          (session.lessons || []).filter((lesson) => Number(lesson.lesson_template_id) === Number(plan.id))
        );
      });
      session.setDataValue('lessonPlans', plans);
    }
    return res.json({
      success: true,
      data: { date, week: weekScope, sessions },
    });
  } catch (error) {
    return next(error);
  }
}

async function listScopedTeachers(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext || {};
    if (!academicYearId || !termId) {
      throw new AppError('Select an academic year and term', 400, 'TERM_REQUIRED');
    }

    const scope = req.authScope || {};
    const sectionIds = getSectionIds(req);
    const lessonWhere = { academic_year_id: academicYearId, term_id: termId };
    const assignmentWhere = {
      academic_year_id: academicYearId,
      term_id: termId,
    };
    if (sectionIds) {
      lessonWhere.section_id = { [Op.in]: sectionIds.length ? sectionIds : [-1] };
      assignmentWhere.section_id = { [Op.in]: sectionIds.length ? sectionIds : [-1] };
    }
    if (scope.gradeLevelIds?.length) {
      lessonWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
      assignmentWhere.grade_level_id = { [Op.in]: scope.gradeLevelIds };
    }
    if (scope.subjectIds?.length) {
      lessonWhere.subject_id = { [Op.in]: scope.subjectIds };
      assignmentWhere.subject_id = { [Op.in]: scope.subjectIds };
    }
    await applyStreamScope(lessonWhere, scope);
    if (scope.streamIds?.length) {
      assignmentWhere[Op.or] = [
        { stream_id: null },
        { stream_id: { [Op.in]: scope.streamIds } },
      ];
    }
    if (req.user.activeRole === 'class_teacher') {
      const streamIds = (scope.streamIds || []).map(Number).filter((id) => id > 0);
      lessonWhere.stream_id = { [Op.in]: streamIds.length ? streamIds : [-1] };
      assignmentWhere.stream_id = { [Op.in]: streamIds.length ? streamIds : [-1] };
    }
    addPanelHeadSubjectScope(lessonWhere, req);
    addPanelHeadSubjectScope(assignmentWhere, req);

    const [lessons, assignments, teacherRole] = await Promise.all([
      TimetableSlot.findAll({
        where: lessonWhere,
        include: [
          { model: User, as: 'teacher', attributes: ['id', 'full_name', 'staff_number'] },
          { model: Subject, as: 'subject', attributes: ['id', 'name'] },
          { model: Section, as: 'section', attributes: ['id', 'name', 'code'] },
          { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
          { model: Stream, as: 'stream', attributes: ['id', 'name'] },
        ],
      }),
      TeacherSubjectAssignment.findAll({
        where: assignmentWhere,
        include: [
          { model: User, as: 'teacher', attributes: ['id', 'full_name', 'staff_number'] },
          { model: Subject, as: 'subject', attributes: ['id', 'name'] },
          { model: Section, as: 'section', attributes: ['id', 'name', 'code'] },
          { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
          { model: Stream, as: 'stream', attributes: ['id', 'name'] },
        ],
      }),
      ['admin', 'superadmin'].includes(req.user.activeRole)
        ? Role.findOne({ where: { slug: 'teacher' }, attributes: ['id'] })
        : Promise.resolve(null),
    ]);

    const teachersById = new Map();
    const getTeacher = (teacher) => {
      if (!teacher) return null;
      const id = Number(teacher.id);
      if (!teachersById.has(id)) {
        teachersById.set(id, {
          id,
          full_name: teacher.full_name,
          staff_number: teacher.staff_number,
          subjects: [],
          classes: [],
        });
      }
      return teachersById.get(id);
    };
    const addUnique = (list, item, key) => {
      if (item && !list.some((existing) => existing[key] === item[key])) list.push(item);
    };

    if (teacherRole) {
      const rosterIncludes = [{
        model: UserRole,
        as: 'userRoles',
        where: { role_id: teacherRole.id },
        attributes: [],
        required: true,
      }];
      if (sectionIds) {
        rosterIncludes.push({
          model: UserSection,
          as: 'userSections',
          where: { section_id: { [Op.in]: sectionIds.length ? sectionIds : [-1] } },
          attributes: [],
          required: true,
        });
      }
      const roster = await User.findAll({
        where: { user_type: 'STAFF', is_active: true },
        attributes: ['id', 'full_name', 'staff_number'],
        include: rosterIncludes,
        order: [['full_name', 'ASC']],
      });
      roster.forEach(getTeacher);
    }

    for (const assignment of assignments) {
      const teacher = getTeacher(assignment.teacher);
      if (!teacher) continue;
      addUnique(teacher.subjects, assignment.subject, 'id');
      addUnique(teacher.classes, {
        id: `${assignment.section_id}-${assignment.grade_level_id}-${assignment.stream_id || 'class'}`,
        name: [
          assignment.gradeLevel?.name,
          assignment.stream?.name,
        ].filter(Boolean).join(' ') || assignment.section?.name,
        sectionCode: assignment.section?.code,
      }, 'id');
    }
    for (const lesson of lessons) {
      const teacher = getTeacher(lesson.teacher);
      if (!teacher) continue;
      addUnique(teacher.subjects, lesson.subject, 'id');
      addUnique(teacher.classes, {
        id: `${lesson.section_id}-${lesson.grade_level_id}-${lesson.stream_id || 'block'}`,
        name: [lesson.gradeLevel?.name, lesson.stream?.name].filter(Boolean).join(' '),
        sectionCode: lesson.section?.code,
      }, 'id');
    }

    return res.json({
      success: true,
      data: { teachers: [...teachersById.values()].sort((a, b) => a.full_name.localeCompare(b.full_name)) },
    });
  } catch (error) {
    return next(error);
  }
}

function countTermWeeks(startDate, endDate) {
  const parse = (value) => {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  };
  const start = parse(startDate);
  const end = parse(endDate);
  if (!start || !end || end < start) return 0;
  const firstSunday = new Date(start);
  firstSunday.setUTCDate(start.getUTCDate() - start.getUTCDay());
  let count = 0;
  for (let cursor = new Date(firstSunday); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    count += 1;
  }
  return count;
}

// Week condition for session queries: a week-tied lesson collides with a
// recurring (null-week) lesson or one tied to the same week; a recurring
// lesson collides with any existing lesson for that class/day.
function weekScopeCondition(weekNumber) {
  if (weekNumber === null || weekNumber === undefined) return {};
  return { [Op.or]: [{ week_number: null }, { week_number: weekNumber }] };
}

async function validateSessionInput(req, input, currentSession = null, transaction = null) {
  const sectionId = validId(input.sectionId ?? currentSession?.section_id, 'section');
  const gradeLevelId = validId(input.gradeLevelId ?? currentSession?.grade_level_id, 'class');
  const dayOfWeek = String(input.dayOfWeek ?? currentSession?.day_of_week ?? '').toUpperCase();
  const name = String(input.name ?? currentSession?.name ?? '').trim();
  let startTime = input.startTime ?? currentSession?.start_time;
  let endTime = input.endTime ?? currentSession?.end_time;
  if (!DAYS.has(dayOfWeek)) throw new AppError('Select a valid day of the week', 400, 'INVALID_DAY');
  if (!name || name.length > 100) throw new AppError('Session name is required and must be under 100 characters', 400, 'INVALID_SESSION_NAME');
  const canonicalName = LESSON_NAMES.find((lessonName) => lessonName.toLowerCase() === name.toLowerCase());
  if (!canonicalName && name !== currentSession?.name) {
    throw new AppError('Select Morning Preps or Evening Preps as the lesson name', 400, 'INVALID_SESSION_NAME');
  }
  if (canonicalName) {
    // Prep times are configured by admin/superadmin. Other users pick the
    // prep and the configured times are applied; any times they send are
    // ignored so the configured schedule cannot be changed by them.
    const config = await getOrCreateLessonTimeConfig(canonicalName, sectionId, transaction);
    if (isLessonTimeConfigAdmin(req) && input.startTime && input.endTime) {
      startTime = validateTime(input.startTime, 'start time');
      endTime = validateTime(input.endTime, 'end time');
      if (config && (String(config.start_time).slice(0, 5) !== startTime.slice(0, 5) || String(config.end_time).slice(0, 5) !== endTime.slice(0, 5))) {
        await config.update({ start_time: startTime, end_time: endTime }, { transaction });
      }
    } else if (config) {
      startTime = config.start_time;
      endTime = config.end_time;
    }
  }
  startTime = validateTime(startTime, 'start time');
  endTime = validateTime(endTime, 'end time');
  if (startTime >= endTime) throw new AppError('Session end time must be after its start time', 400, 'INVALID_SESSION_TIME');

  // Lessons are tied to a specific term week (auto-configured from the term
  // dates) and day. weekNumber null remains allowed for legacy recurring
  // sessions when the caller does not specify a week.
  let weekNumber = null;
  const rawWeekNumber = input.weekNumber ?? currentSession?.week_number;
  if (rawWeekNumber !== undefined && rawWeekNumber !== null && rawWeekNumber !== '') {
    weekNumber = Number(rawWeekNumber);
    if (!Number.isInteger(weekNumber) || weekNumber < 1) {
      throw new AppError('Select a valid term week for this lesson', 400, 'INVALID_WEEK');
    }
    const termIdForWeek = req.temporalContext?.termId || currentSession?.term_id;
    const term = termIdForWeek
      ? await Term.findByPk(termIdForWeek, { attributes: ['start_date', 'end_date'], transaction })
      : null;
    const totalWeeks = term ? countTermWeeks(term.start_date, term.end_date) : 0;
    if (totalWeeks && weekNumber > totalWeeks) {
      throw new AppError(`This term has ${totalWeeks} weeks. Select a week between 1 and ${totalWeeks}.`, 400, 'INVALID_WEEK');
    }
  }

  assertSectionScope(req, sectionId);
  const grade = await GradeLevel.findOne({
    where: { id: gradeLevelId, section_id: sectionId },
    transaction,
  });
  if (!grade) throw new AppError('The selected class does not belong to this section', 400, 'CLASS_SECTION_MISMATCH');
  if (!req.authScope?.isUnrestricted && req.authScope?.gradeLevelIds?.length &&
      !req.authScope.gradeLevelIds.map(Number).includes(gradeLevelId)) {
    throw new AppError('This class is outside your assigned scope', 403, 'CLASS_OUT_OF_SCOPE');
  }
  if (!req.authScope?.isUnrestricted && req.authScope?.streamIds?.length) {
    const streams = await Stream.findAll({
      where: {
        grade_level_id: gradeLevelId,
        id: { [Op.in]: req.authScope.streamIds },
      },
      attributes: ['id'],
      transaction,
    });
    if (!streams.length) {
      throw new AppError('This class has no streams in your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
    }
  }
  return { sectionId, gradeLevelId, dayOfWeek, name: canonicalName || name, startTime, endTime, scheduleType: 'CLASS', weekNumber };
}

async function assertSessionTimeAvailable(input, academicYearId, termId, omitId, transaction) {
  const where = {
    academic_year_id: academicYearId,
    term_id: termId,
    grade_level_id: input.gradeLevelId,
    schedule_type: 'CLASS',
    day_of_week: input.dayOfWeek,
    start_time: { [Op.lt]: input.endTime },
    end_time: { [Op.gt]: input.startTime },
    ...weekScopeCondition(input.weekNumber),
  };
  if (omitId) where.id = { [Op.ne]: omitId };
  const overlap = await TimetableSession.findOne({ where, transaction, attributes: ['id', 'name'] });
  if (overlap) {
    throw new AppError(`This session overlaps "${overlap.name}" for the selected class`, 409, 'SESSION_TIME_CONFLICT');
  }
}

// Morning Preps and Evening Preps each run exactly once per class per day.
async function assertPrepScheduledOnce(input, academicYearId, termId, omitId, transaction) {
  if (!LESSON_NAMES.includes(input.name)) return;
  const where = {
    academic_year_id: academicYearId,
    term_id: termId,
    grade_level_id: input.gradeLevelId,
    schedule_type: 'CLASS',
    day_of_week: input.dayOfWeek,
    name: input.name,
    ...weekScopeCondition(input.weekNumber),
  };
  if (omitId) where.id = { [Op.ne]: omitId };
  const existing = await TimetableSession.findOne({ where, transaction, attributes: ['id', 'name'] });
  if (existing) {
    throw new AppError(
      `${input.name} is already scheduled for this class on this day. Each prep runs once per day.`,
      409,
      'PREP_ALREADY_SCHEDULED'
    );
  }
}

function getSessionModelValues(input) {
  return {
    section_id: input.sectionId,
    grade_level_id: input.gradeLevelId,
    stream_id: null,
    name: input.name,
    start_time: input.startTime,
    end_time: input.endTime,
    day_of_week: input.dayOfWeek,
    week_number: input.weekNumber ?? null,
    schedule_type: 'CLASS',
  };
}

async function createSession(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext;
    if (!academicYearId || !termId) throw new AppError('Select an academic year and term', 400, 'TERM_REQUIRED');
    const session = await sequelize.transaction(async (transaction) => {
      const input = await validateSessionInput(req, req.body, null, transaction);
      await assertPrepScheduledOnce(input, academicYearId, termId, null, transaction);
      await assertSessionTimeAvailable(input, academicYearId, termId, null, transaction);
      const period = await Period.create(
        { name: input.name, start_time: input.startTime, end_time: input.endTime, order_index: 1 },
        { transaction }
      );
      const session = await TimetableSession.create({
        ...getSessionModelValues(input),
        academic_year_id: academicYearId,
        term_id: termId,
        period_id: period.id,
      }, { transaction });
      return session;
    });
    return res.status(201).json({ success: true, data: session });
  } catch (error) {
    return next(error);
  }
}

async function updateSession(req, res, next) {
  try {
    const session = await sequelize.transaction(async (transaction) => {
      const current = await getVisibleSession(req, req.params.sessionId, transaction);
      const input = await validateSessionInput(req, req.body, current, transaction);
      await assertPrepScheduledOnce(input, current.academic_year_id, current.term_id, current.id, transaction);
      await assertSessionTimeAvailable(
        input,
        current.academic_year_id,
        current.term_id,
        current.id,
        transaction
      );
      const lessons = await TimetableSlot.findAll({
        where: { session_id: current.id },
        transaction,
      });
      if (lessons.length && Number(current.grade_level_id) !== input.gradeLevelId) {
        throw new AppError('A scheduled class cannot be changed while lessons are assigned', 409, 'SESSION_CLASS_HAS_LESSONS');
      }
      await current.update(getSessionModelValues(input), { transaction });
      await Period.update(
        { name: input.name, start_time: input.startTime, end_time: input.endTime },
        { where: { id: current.period_id }, transaction }
      );
      await TimetableSlot.update(
        { day_of_week: input.dayOfWeek },
        { where: { session_id: current.id }, transaction }
      );
      await TimetableSlot.update(
        { lesson_name: input.name },
        { where: { session_id: current.id, lesson_template_id: null }, transaction }
      );
      return current;
    });
    return res.json({ success: true, data: session });
  } catch (error) {
    return next(error);
  }
}

async function deleteSession(req, res, next) {
  try {
    const session = await getVisibleSession(req, req.params.sessionId);
    await sequelize.transaction(async (transaction) => {
      const lessonPlans = await LessonTemplate.findAll({
        where: { session_id: session.id },
        attributes: ['id'],
        transaction,
      });
      const planIds = lessonPlans.map((p) => p.id);
      const slotWhere = planIds.length
        ? { [Op.or]: [{ session_id: session.id }, { lesson_template_id: { [Op.in]: planIds } }] }
        : { session_id: session.id };
      const slots = await TimetableSlot.findAll({
        where: slotWhere,
        attributes: ['id'],
        transaction,
      });
      const slotIds = slots.map((s) => s.id);
      await removeTimetableHistory(slotIds, transaction);
      if (slotIds.length) {
        await TimetableSlot.destroy({
          where: { id: { [Op.in]: slotIds } },
          transaction,
        });
      }
      await LessonTemplate.destroy({ where: { session_id: session.id }, transaction });
      await session.destroy({ transaction });
    });
    return res.json({ success: true, message: 'Session deleted' });
  } catch (error) {
    return next(error);
  }
}

async function getVisibleLesson(req, lessonId, transaction = null) {
  const lesson = await TimetableSlot.findByPk(validId(lessonId, 'lesson'), {
    include: [{
      model: TimetableSession,
      as: 'session',
      include: [
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
        { model: Stream, as: 'stream', attributes: ['id', 'name'] },
      ],
    }, {
      model: Stream,
      as: 'stream',
      attributes: ['id', 'name'],
    }],
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!lesson) throw new AppError('Lesson not found', 404, 'LESSON_NOT_FOUND');
  assertTemporalMatch(req, lesson.academic_year_id, lesson.term_id);
  if (!lesson.session) {
    throw new AppError('Legacy lessons without a timetable slot are archived and cannot be changed', 409, 'LEGACY_LESSON_ARCHIVED');
  }
  await getVisibleSession(req, lesson.session_id, transaction);
  if (!lesson.stream_id) {
    throw new AppError('This lesson assignment is missing its stream', 409, 'LESSON_STREAM_REQUIRED');
  }
  const scope = req.authScope;
  if (!scope || scope.isUnrestricted) return lesson;
  if (scope.subjectIds?.length && !scope.subjectIds.map(Number).includes(Number(lesson.subject_id))) {
    throw new AppError('This subject is outside your assigned scope', 403, 'SUBJECT_OUT_OF_SCOPE');
  }
  if (scope.streamIds?.length && lesson.stream_id &&
      !scope.streamIds.map(Number).includes(Number(lesson.stream_id))) {
    throw new AppError('This stream is outside your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
  }
  if (req.user.activeRole === 'teacher' && Number(lesson.teacher_id) !== Number(req.user.id)) {
    throw new AppError('This lesson is outside your assigned scope', 403, 'LESSON_OUT_OF_SCOPE');
  }
  return lesson;
}

async function resolveSubjectAssignmentTeacherId(
  { subjectId, sectionId, gradeLevelId, streamId, academicYearId, termId },
  transaction
) {
  if (!subjectId) return null;
  const assignments = await TeacherSubjectAssignment.findAll({
    where: {
      subject_id: subjectId,
      section_id: sectionId,
      grade_level_id: gradeLevelId,
      academic_year_id: academicYearId,
      term_id: termId,
      [Op.or]: [{ stream_id: streamId }, { stream_id: null }],
    },
    attributes: ['teacher_id', 'stream_id'],
    transaction,
  });
  if (!assignments.length) return null;
  const streamSpecific = assignments.filter((assignment) => Number(assignment.stream_id) === Number(streamId));
  const pool = streamSpecific.length ? streamSpecific : assignments;
  const teacherIds = [...new Set(pool.map((assignment) => Number(assignment.teacher_id)))];
  return teacherIds.length === 1 ? teacherIds[0] : null;
}

async function validateLessonAssignment(req, session, input, transaction, currentLesson = null) {
  const providedName = String(input.name ?? currentLesson?.lesson_name ?? '').trim();
  const subjectValue = input.subjectId === undefined ? currentLesson?.subject_id : input.subjectId;
  const teacherValue = input.teacherId === undefined ? currentLesson?.teacher_id : input.teacherId;
  const subjectId = subjectValue == null || subjectValue === '' ? null : validId(subjectValue, 'subject');
  let teacherId = teacherValue == null || teacherValue === '' ? null : validId(teacherValue, 'teacher');
  const streamId = validId(input.streamId ?? currentLesson?.stream_id, 'stream');
  if (!subjectId && !teacherId) {
    throw new AppError('Assign a subject, a teacher, or both to this stream lesson', 400, 'LESSON_ASSIGNMENT_EMPTY');
  }
  if (currentLesson && Number(currentLesson.stream_id) !== streamId) {
    throw new AppError('Move an assignment by creating it under the destination stream', 400, 'LESSON_STREAM_IMMUTABLE');
  }
  const stream = await Stream.findOne({
    where: { id: streamId, grade_level_id: session.grade_level_id },
    transaction,
  });
  if (!stream) throw new AppError('The selected stream is not part of this class', 400, 'STREAM_CLASS_MISMATCH');
  if (!req.authScope?.isUnrestricted && req.authScope?.streamIds?.length &&
      !req.authScope.streamIds.map(Number).includes(streamId)) {
    throw new AppError('This stream is outside your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
  }
  const subject = subjectId ? await Subject.findByPk(subjectId, { transaction }) : null;
  if (subjectId && (!subject || (subject.section_id && Number(subject.section_id) !== Number(session.section_id)))) {
    throw new AppError('The selected subject is not available in this section', 400, 'SUBJECT_SECTION_MISMATCH');
  }
  const name = providedName || subject?.name || session.name;
  if (!name || name.length > 120) throw new AppError('Lesson name must be under 120 characters', 400, 'INVALID_LESSON_NAME');
  if (teacherId) {
    const teacherRole = await Role.findOne({ where: { slug: 'teacher' }, transaction });
    const [teacher, teacherSection] = await Promise.all([
      User.findOne({
        where: { id: teacherId, user_type: 'STAFF', is_active: true },
        include: [{
          model: UserRole,
          as: 'userRoles',
          where: { role_id: teacherRole?.id || -1 },
          required: true,
        }],
        transaction,
      }),
      UserSection.findOne({
        where: { user_id: teacherId, section_id: session.section_id },
        attributes: ['user_id'],
        transaction,
      }),
    ]);
    if (!teacher) throw new AppError('Select an active staff member with the Teacher role', 400, 'INVALID_TEACHER');
    if (!teacherSection) {
      throw new AppError(
        'Assign this teacher to the lesson’s section before adding them to its timetable',
        409,
        'TEACHER_SECTION_REQUIRED'
      );
    }
  }
  if (subjectId && teacherId) {
    const assignment = await TeacherSubjectAssignment.findOne({
      where: {
        teacher_id: teacherId,
        subject_id: subjectId,
        section_id: session.section_id,
        academic_year_id: session.academic_year_id,
        term_id: session.term_id,
        grade_level_id: session.grade_level_id,
        [Op.or]: [{ stream_id: null }, { stream_id: streamId }],
      },
      transaction,
    });
    if (!assignment) {
      // Assigning a subject + teacher from the timetable editor creates the
      // teacher-subject assignment for this stream in the same transaction,
      // so the editor never dead-ends on a missing prerequisite assignment.
      await TeacherSubjectAssignment.findOrCreate({
        where: {
          teacher_id: teacherId,
          subject_id: subjectId,
          section_id: session.section_id,
          academic_year_id: session.academic_year_id,
          term_id: session.term_id,
          grade_level_id: session.grade_level_id,
          stream_id: streamId,
        },
        transaction,
      });
    }
  } else if (teacherId) {
    const assignment = await TeacherSubjectAssignment.findOne({
      where: {
        teacher_id: teacherId,
        section_id: session.section_id,
        academic_year_id: session.academic_year_id,
        term_id: session.term_id,
        grade_level_id: session.grade_level_id,
        [Op.or]: [{ stream_id: null }, { stream_id: streamId }],
      },
      transaction,
    });
    if (!assignment) {
      throw new AppError('Assign this teacher to a subject in the stream first', 409, 'TEACHER_STREAM_ASSIGNMENT_REQUIRED');
    }
  }
  if (subjectId && !teacherId) {
    teacherId = await resolveSubjectAssignmentTeacherId(
      {
        subjectId,
        sectionId: session.section_id,
        gradeLevelId: session.grade_level_id,
        streamId,
        academicYearId: session.academic_year_id,
        termId: session.term_id,
      },
      transaction
    );
  }
  if (teacherId) {
    const overlappingSessions = await TimetableSession.findAll({
      where: {
        academic_year_id: session.academic_year_id,
        term_id: session.term_id,
        day_of_week: session.day_of_week,
        start_time: { [Op.lt]: session.end_time },
        end_time: { [Op.gt]: session.start_time },
      },
      attributes: ['id'],
      transaction,
    });
    const conflictingLesson = await TimetableSlot.findOne({
      where: {
        teacher_id: teacherId,
        session_id: { [Op.in]: overlappingSessions.map((row) => row.id) },
        ...(currentLesson ? { id: { [Op.ne]: currentLesson.id } } : {}),
      },
      include: [{ model: Subject, as: 'subject', attributes: ['name'] }],
      transaction,
    });
    if (conflictingLesson) {
      throw new AppError(
        `This teacher already has a lesson at that time (${conflictingLesson.subject?.name || 'another subject'})`,
        409,
        'TEACHER_TIME_CONFLICT'
      );
    }
  }
  return { lesson_name: name, subject_id: subjectId, teacher_id: teacherId, stream_id: streamId };
}

async function notifyTeacherAssignment(transaction, teacherId, type, message, metadata) {
  if (!teacherId) return;
  await TeacherNotification.create({
    user_id: teacherId,
    notification_type: type,
    message,
    metadata,
  }, { transaction });
}

function getAssignmentNotificationMessage(session, streamName, subjectName, removed = false) {
  const action = removed ? 'You have been removed from' : 'You have been assigned to';
  const lessonLabel = subjectName || session?.name || 'a lesson';
  const classLabel = session?.gradeLevel?.name || 'your class';
  const when = session
    ? ` on ${session.day_of_week} from ${session.start_time} to ${session.end_time}`
    : '';
  return `${action} ${lessonLabel} in ${classLabel}${streamName ? ` ${streamName}` : ''}${when}.`;
}

async function getVisibleLessonPlan(req, lessonPlanId, transaction = null) {
  const plan = await LessonTemplate.findByPk(validId(lessonPlanId, 'lesson'), {
    include: [{
      model: TimetableSession,
      as: 'session',
      include: [
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
        { model: Stream, as: 'stream', attributes: ['id', 'name'] },
      ],
    }],
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!plan) throw new AppError('Lesson not found', 404, 'LESSON_NOT_FOUND');
  if (!plan.session) throw new AppError('The lesson session no longer exists', 404, 'SESSION_NOT_FOUND');
  await getVisibleSession(req, plan.session_id, transaction);
  return plan;
}

async function createLessonPlan(req, res, next) {
  try {
    const plan = await sequelize.transaction(async (transaction) => {
      const session = await getVisibleSession(req, req.params.sessionId, transaction);
      const name = String(req.body.name || '').trim();
      if (!name || name.length > 120) {
        throw new AppError('Lesson name is required and must be under 120 characters', 400, 'INVALID_LESSON_NAME');
      }
      return LessonTemplate.create({ session_id: session.id, name }, { transaction });
    });
    return res.status(201).json({ success: true, data: plan });
  } catch (error) {
    return next(error);
  }
}

async function updateLessonPlan(req, res, next) {
  try {
    const plan = await sequelize.transaction(async (transaction) => {
      const current = await getVisibleLessonPlan(req, req.params.lessonPlanId, transaction);
      const name = String(req.body.name || '').trim();
      if (!name || name.length > 120) {
        throw new AppError('Lesson name is required and must be under 120 characters', 400, 'INVALID_LESSON_NAME');
      }
      await current.update({ name }, { transaction });
      await TimetableSlot.update(
        { lesson_name: name },
        { where: { lesson_template_id: current.id }, transaction }
      );
      return current;
    });
    return res.json({ success: true, data: plan });
  } catch (error) {
    return next(error);
  }
}

async function deleteLessonPlan(req, res, next) {
  try {
    await sequelize.transaction(async (transaction) => {
      const plan = await getVisibleLessonPlan(req, req.params.lessonPlanId, transaction);
      const slots = await TimetableSlot.findAll({
        where: { lesson_template_id: plan.id },
        attributes: ['id'],
        transaction,
      });
      const slotIds = slots.map((s) => s.id);
      await removeTimetableHistory(slotIds, transaction);
      if (slotIds.length) {
        await TimetableSlot.destroy({
          where: { id: { [Op.in]: slotIds } },
          transaction,
        });
      }
      await plan.destroy({ transaction });
    });
    return res.json({ success: true, message: 'Lesson deleted' });
  } catch (error) {
    return next(error);
  }
}

async function createLessonAssignment(req, res, next) {
  try {
    const lesson = await sequelize.transaction(async (transaction) => {
      const plan = await getVisibleLessonPlan(req, req.params.lessonPlanId, transaction);
      const session = await getVisibleSession(req, plan.session_id, transaction);
      const data = await validateLessonAssignment(
        req,
        session,
        { ...req.body, name: plan.name },
        transaction
      );
      const existing = await TimetableSlot.findOne({
        where: { lesson_template_id: plan.id, stream_id: data.stream_id },
        transaction,
      });
      if (existing) {
        throw new AppError('This timetable slot already has a subject and teacher assigned', 409, 'LESSON_ALREADY_ASSIGNED');
      }
      const lesson = await TimetableSlot.create({
        ...data,
        lesson_template_id: plan.id,
        session_id: session.id,
        academic_year_id: session.academic_year_id,
        term_id: session.term_id,
        section_id: session.section_id,
        grade_level_id: session.grade_level_id,
        period_id: session.period_id,
        day_of_week: session.day_of_week,
      }, { transaction });
      const subject = data.subject_id ? await Subject.findByPk(data.subject_id, { transaction }) : null;
      const stream = await Stream.findByPk(data.stream_id, { transaction });
      await notifyTeacherAssignment(
        transaction,
        data.teacher_id,
        'LESSON_ASSIGNED',
        getAssignmentNotificationMessage(session, stream.name, subject?.name || data.lesson_name),
        { timetableSlotId: lesson.id, sessionId: session.id, streamId: stream.id }
      );
      return lesson;
    });
    return res.status(201).json({ success: true, data: lesson });
  } catch (error) {
    return next(error);
  }
}

async function createSessionAssignment(req, res, next) {
  try {
    const lesson = await sequelize.transaction(async (transaction) => {
      const session = await getVisibleSession(req, req.params.sessionId, transaction);
      const data = await validateLessonAssignment(
        req,
        session,
        { ...req.body, name: session.name },
        transaction
      );
      const existing = await TimetableSlot.findOne({
        where: {
          session_id: session.id,
          lesson_template_id: null,
          stream_id: data.stream_id,
        },
        transaction,
      });
      if (existing) {
        throw new AppError('This stream already has an assignment for the lesson', 409, 'LESSON_ALREADY_ASSIGNED');
      }
      const lesson = await TimetableSlot.create({
        ...data,
        lesson_template_id: null,
        session_id: session.id,
        academic_year_id: session.academic_year_id,
        term_id: session.term_id,
        section_id: session.section_id,
        grade_level_id: session.grade_level_id,
        period_id: session.period_id,
        day_of_week: session.day_of_week,
      }, { transaction });
      const subject = data.subject_id ? await Subject.findByPk(data.subject_id, { transaction }) : null;
      const stream = await Stream.findByPk(data.stream_id, { transaction });
      await notifyTeacherAssignment(
        transaction,
        data.teacher_id,
        'LESSON_ASSIGNED',
        getAssignmentNotificationMessage(session, stream.name, subject?.name || data.lesson_name),
        { timetableSlotId: lesson.id, sessionId: session.id, streamId: stream.id }
      );
      return lesson;
    });
    return res.status(201).json({ success: true, data: lesson });
  } catch (error) {
    return next(error);
  }
}

async function createLesson(req, res, next) {
  try {
    const lesson = await sequelize.transaction(async (transaction) => {
      const session = await getVisibleSession(req, req.params.sessionId, transaction);
      const data = await validateLessonAssignment(req, session, req.body, transaction);
      const [lessonPlan] = await LessonTemplate.findOrCreate({
        where: { session_id: session.id, name: data.lesson_name },
        defaults: { session_id: session.id, name: data.lesson_name },
        transaction,
      });
      const existing = await TimetableSlot.findOne({
        where: { lesson_template_id: lessonPlan.id, stream_id: data.stream_id },
        transaction,
      });
      if (existing) {
        throw new AppError('This timetable slot already has a subject and teacher assigned', 409, 'LESSON_ALREADY_ASSIGNED');
      }
      const lesson = await TimetableSlot.create({
        ...data,
        lesson_template_id: lessonPlan.id,
        session_id: session.id,
        academic_year_id: session.academic_year_id,
        term_id: session.term_id,
        section_id: session.section_id,
        grade_level_id: session.grade_level_id,
        period_id: session.period_id,
        day_of_week: session.day_of_week,
      }, { transaction });
      const subject = data.subject_id ? await Subject.findByPk(data.subject_id, { transaction }) : null;
      const stream = await Stream.findByPk(data.stream_id, { transaction });
      await notifyTeacherAssignment(
        transaction,
        data.teacher_id,
        'LESSON_ASSIGNED',
        getAssignmentNotificationMessage(session, stream.name, subject?.name || data.lesson_name),
        { timetableSlotId: lesson.id, sessionId: session.id, streamId: stream.id }
      );
      return lesson;
    });
    return res.status(201).json({ success: true, data: lesson });
  } catch (error) {
    return next(error);
  }
}

async function updateLesson(req, res, next) {
  try {
    const lesson = await sequelize.transaction(async (transaction) => {
      const current = await getVisibleLesson(req, req.params.lessonId, transaction);
      if (!current.session) throw new AppError('Legacy lessons need a timetable session before editing', 409, 'SESSION_REQUIRED');
      const lessonPlan = current.lesson_template_id
        ? await LessonTemplate.findByPk(current.lesson_template_id, { transaction })
        : null;
      if (current.lesson_template_id && !lessonPlan) {
        throw new AppError('The lesson plan no longer exists', 404, 'LESSON_NOT_FOUND');
      }
      const data = await validateLessonAssignment(
        req,
        current.session,
        { ...req.body, ...(lessonPlan ? { name: lessonPlan.name } : {}) },
        transaction,
        current
      );
      const subject = data.subject_id ? await Subject.findByPk(data.subject_id, { transaction }) : null;
      const previousSubject = current.subject_id ? await Subject.findByPk(current.subject_id, { transaction }) : null;
      const stream = await Stream.findByPk(data.stream_id, { transaction });
      const previousTeacherId = current.teacher_id ? Number(current.teacher_id) : null;
      const nextTeacherId = data.teacher_id ? Number(data.teacher_id) : null;
      const assignmentChanged = previousTeacherId !== nextTeacherId ||
        Number(current.subject_id || 0) !== Number(data.subject_id || 0);
      await current.update(data, { transaction });
      if (assignmentChanged && previousTeacherId && previousTeacherId !== nextTeacherId) {
        await notifyTeacherAssignment(
          transaction,
          previousTeacherId,
          'LESSON_REASSIGNED',
          getAssignmentNotificationMessage(current.session, stream.name, previousSubject?.name || current.lesson_name, true),
          { timetableSlotId: current.id, sessionId: current.session_id, streamId: current.stream_id }
        );
      }
      if (assignmentChanged && nextTeacherId) {
        await notifyTeacherAssignment(
          transaction,
          nextTeacherId,
          previousTeacherId === nextTeacherId ? 'LESSON_UPDATED' : 'LESSON_ASSIGNED',
          getAssignmentNotificationMessage(current.session, stream.name, subject?.name || data.lesson_name),
          { timetableSlotId: current.id, sessionId: current.session_id, streamId: current.stream_id }
        );
      }
      return current;
    });
    return res.json({ success: true, data: lesson });
  } catch (error) {
    return next(error);
  }
}

async function deleteLesson(req, res, next) {
  try {
    const lesson = await getVisibleLesson(req, req.params.lessonId);
    await sequelize.transaction(async (transaction) => {
      await removeTimetableHistory([lesson.id], transaction);
      await lesson.destroy({ transaction });
    });
    return res.json({ success: true, message: 'Lesson deleted' });
  } catch (error) {
    return next(error);
  }
}

async function recordLessonStatus(req, res, next) {
  try {
    const lesson = await getVisibleLesson(req, req.params.lessonId);
    if (!lesson.subject_id) {
      throw new AppError('Assign both a subject and teacher before recording lesson attendance', 409, 'LESSON_ASSIGNMENT_INCOMPLETE');
    }
    if (!lesson.teacher_id) {
      const resolvedTeacherId = await resolveSubjectAssignmentTeacherId(
        {
          subjectId: lesson.subject_id,
          sectionId: lesson.section_id,
          gradeLevelId: lesson.grade_level_id,
          streamId: lesson.stream_id,
          academicYearId: lesson.academic_year_id,
          termId: lesson.term_id,
        },
        null
      );
      if (resolvedTeacherId) {
        await lesson.update({ teacher_id: resolvedTeacherId });
        lesson.teacher_id = resolvedTeacherId;
      }
    }
    if (!lesson.teacher_id) {
      throw new AppError('Assign both a subject and teacher before recording lesson attendance', 409, 'LESSON_ASSIGNMENT_INCOMPLETE');
    }
    const scheduledDate = String(req.body.scheduledDate || '');
    const status = String(req.body.status || '').toUpperCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
      throw new AppError('Enter the scheduled lesson date', 400, 'INVALID_DATE');
    }
    const parsedDate = new Date(`${scheduledDate}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== scheduledDate) {
      throw new AppError('Enter a valid scheduled lesson date', 400, 'INVALID_DATE');
    }
    if (!STATUSES.has(status)) throw new AppError('Choose attended, missed, or make-up', 400, 'INVALID_LESSON_STATUS');
    const term = req.temporalContext?.term;
    if (
      (term?.startDate && scheduledDate < String(term.startDate).slice(0, 10)) ||
      (term?.endDate && scheduledDate > String(term.endDate).slice(0, 10))
    ) {
      throw new AppError('The lesson date must fall within the selected academic term', 400, 'DATE_OUT_OF_TERM');
    }
    if (status !== 'MAKEUP') {
      const weekday = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][parsedDate.getUTCDay()];
      if (weekday !== (lesson.session?.day_of_week || lesson.day_of_week)) {
        throw new AppError('Choose a date that matches the lesson schedule', 400, 'DATE_NOT_SCHEDULED');
      }
    }
    const makeupForId = req.body.makeupForId ? validId(req.body.makeupForId, 'missed lesson record') : null;
    let originalMissed = null;
    if (makeupForId) {
      originalMissed = await LessonStatusRecord.findOne({
        where: { id: makeupForId, status: 'MISSED', scheduled_date: { [Op.lt]: scheduledDate } },
        include: [{ model: TimetableSlot, as: 'lesson', attributes: ['section_id', 'grade_level_id', 'stream_id', 'subject_id'] }],
      });
      if (!originalMissed ||
          Number(originalMissed.lesson.section_id) !== Number(lesson.section_id) ||
          Number(originalMissed.lesson.grade_level_id) !== Number(lesson.grade_level_id) ||
          Number(originalMissed.lesson.stream_id || 0) !== Number(lesson.stream_id || 0) ||
          Number(originalMissed.lesson.subject_id) !== Number(lesson.subject_id)) {
        throw new AppError('Choose a previous missed lesson for this class, stream, and subject', 400, 'INVALID_MAKEUP_REFERENCE');
      }
    }
    if (status === 'MAKEUP' && !makeupForId) {
      throw new AppError('Link this make-up lesson to the particular missed lesson it replaces', 400, 'MAKEUP_LINK_REQUIRED');
    } else if (status !== 'MAKEUP' && makeupForId) {
      throw new AppError('Only a make-up lesson can reference a missed occurrence', 400, 'MAKEUP_REFERENCE_NOT_ALLOWED');
    }
    if (req.user.activeRole === 'academic_chair') {
      // Chairs may record a lesson only when the class teacher (or another
      // recorder) has not already recorded that occurrence.
      const existingRecord = await LessonStatusRecord.findOne({
        where: { timetable_slot_id: lesson.id, scheduled_date: scheduledDate },
        attributes: ['id', 'status', 'recorded_by'],
      });
      if (existingRecord && Number(existingRecord.recorded_by) !== Number(req.user.id)) {
        throw new AppError(
          `This lesson has already been recorded as ${existingRecord.status.toLowerCase()} for this date.`,
          409,
          'STATUS_ALREADY_RECORDED'
        );
      }
    }
    const saveRecord = () => sequelize.transaction(async (transaction) => {
      const [row] = await LessonStatusRecord.findOrCreate({
        where: { timetable_slot_id: lesson.id, scheduled_date: scheduledDate },
        defaults: {
          status,
          makeup_for_id: makeupForId,
          recorded_by: req.user.id,
          notes: req.body.notes ? String(req.body.notes).trim() : null,
        },
        transaction,
      });
      if (row.status !== status || Number(row.makeup_for_id || 0) !== Number(makeupForId || 0) ||
          row.recorded_by !== req.user.id || row.notes !== (req.body.notes ? String(req.body.notes).trim() : null)) {
        await row.update({
          status,
          makeup_for_id: makeupForId,
          recorded_by: req.user.id,
          notes: req.body.notes ? String(req.body.notes).trim() : null,
        }, { transaction });
      }
      return row;
    });
    let record;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        record = await saveRecord();
        break;
      } catch (err) {
        if (err.name !== 'SequelizeUniqueConstraintError' || attempt === 2) throw err;
      }
    }
    return res.json({ success: true, data: record });
  } catch (error) {
    return next(error);
  }
}

async function listMissedOccurrences(req, res, next) {
  try {
    const lesson = await getVisibleLesson(req, req.query.lessonId);
    const where = {
      status: 'MISSED',
      scheduled_date: { [Op.lt]: String(req.query.beforeDate || new Date().toISOString().slice(0, 10)) },
    };
    const missed = await LessonStatusRecord.findAll({
      where,
      include: [{
        model: TimetableSlot,
        as: 'lesson',
        where: {
          section_id: lesson.section_id,
          grade_level_id: lesson.grade_level_id,
          subject_id: lesson.subject_id,
          ...(lesson.stream_id ? { stream_id: lesson.stream_id } : {}),
        },
        attributes: ['id', 'lesson_name', 'stream_id'],
        include: [{ model: Stream, as: 'stream', attributes: ['name'] }],
      }],
      order: [['scheduled_date', 'DESC']],
      limit: 50,
    });
    return res.json({ success: true, data: missed });
  } catch (error) {
    return next(error);
  }
}

async function listTeacherSubjectAssignments(req, res, next) {
  try {
    const { academicYearId, termId } = req.temporalContext;
    if (!academicYearId || !termId) {
      throw new AppError('Select an academic year and term', 400, 'TERM_REQUIRED');
    }
    const scope = req.authScope || {};
    const where = { academic_year_id: academicYearId, term_id: termId };
    const sectionIds = getSectionIds(req);
    if (sectionIds) where.section_id = { [Op.in]: sectionIds.length ? sectionIds : [-1] };
    if (scope.subjectIds?.length) where.subject_id = { [Op.in]: scope.subjectIds };
    if (scope.gradeLevelIds?.length) where.grade_level_id = { [Op.in]: scope.gradeLevelIds };
    if (!scope.isUnrestricted && scope.streamIds?.length) {
      where[Op.or] = [
        { stream_id: null },
        { stream_id: { [Op.in]: scope.streamIds } },
      ];
    }
    addPanelHeadSubjectScope(where, req);
    if (req.user.activeRole === 'class_teacher') {
      const streamIds = (scope.streamIds || []).map(Number).filter((id) => id > 0);
      where.stream_id = { [Op.in]: streamIds.length ? streamIds : [-1] };
    }

    const assignments = await TeacherSubjectAssignment.findAll({
      where,
      include: [
        { model: User, as: 'teacher', attributes: ['id', 'full_name', 'email', 'staff_number'] },
        { model: Subject, as: 'subject', attributes: ['id', 'code', 'name'] },
        { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name', 'section_id'] },
        {
          model: Stream,
          as: 'stream',
          attributes: ['id', 'name', 'code', 'grade_level_id'],
          include: [{ model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] }],
        },
      ],
      order: [
        [{ model: Section, as: 'section' }, 'name', 'ASC'],
        [{ model: Subject, as: 'subject' }, 'name', 'ASC'],
        [{ model: User, as: 'teacher' }, 'full_name', 'ASC'],
      ],
    });

    const teacherRole = await Role.findOne({ where: { slug: 'teacher' }, attributes: ['id'] });
    const teachers = teacherRole
      ? await User.findAll({
          where: { user_type: 'STAFF', is_active: true },
          attributes: ['id', 'full_name', 'staff_number'],
          include: [{
            model: UserRole,
            as: 'userRoles',
            where: { role_id: teacherRole.id },
            attributes: [],
            required: true,
          }, {
            model: UserSection,
            as: 'userSections',
            ...(sectionIds
              ? {
                  where: {
                    section_id: { [Op.in]: sectionIds.length ? sectionIds : [-1] },
                  },
                }
              : {}),
            attributes: ['section_id'],
            required: Boolean(sectionIds),
          }],
          order: [['full_name', 'ASC']],
        })
      : [];
    const assignedTeacherIds = req.user.activeRole === 'panel_head'
      ? new Set(assignments.map((assignment) => Number(assignment.teacher_id)))
      : null;
    const teacherOptions = teachers
      .filter((teacher) => !assignedTeacherIds || assignedTeacherIds.has(Number(teacher.id)))
      .map((teacher) => ({
      id: teacher.id,
      full_name: teacher.full_name,
      staff_number: teacher.staff_number,
      sectionIds: (teacher.userSections || []).map((userSection) => userSection.section_id),
      }));
    const subjectWhere = {};
    if (sectionIds) {
      subjectWhere[Op.or] = [
        { section_id: { [Op.in]: sectionIds.length ? sectionIds : [-1] } },
        { section_id: null },
      ];
    }
    if (scope.subjectIds?.length) subjectWhere.id = { [Op.in]: scope.subjectIds };
    const subjects = await Subject.findAll({
      where: subjectWhere,
      attributes: ['id', 'code', 'name', 'section_id'],
      order: [['name', 'ASC']],
    });
    const gradeWhere = {};
    if (sectionIds) gradeWhere.section_id = { [Op.in]: sectionIds.length ? sectionIds : [-1] };
    if (scope.gradeLevelIds?.length) gradeWhere.id = { [Op.in]: scope.gradeLevelIds };
    const grades = await GradeLevel.findAll({
      where: gradeWhere,
      attributes: ['id', 'name', 'section_id', 'grade_number'],
      order: [['grade_number', 'ASC']],
    });
    const streams = await Stream.findAll({
      attributes: ['id', 'name', 'code', 'grade_level_id'],
      include: [{
        model: GradeLevel,
        as: 'gradeLevel',
        attributes: ['id', 'name', 'section_id'],
        ...(Object.keys(gradeWhere).length ? { where: gradeWhere } : {}),
        required: true,
      }],
      order: [['name', 'ASC']],
    });
    const sections = sectionIds
      ? await Section.findAll({ where: { id: { [Op.in]: sectionIds.length ? sectionIds : [-1] } }, attributes: ['id', 'name', 'code'] })
      : await Section.findAll({ attributes: ['id', 'name', 'code'], order: [['name', 'ASC']] });
    return res.json({ success: true, data: { assignments, teachers: teacherOptions, subjects, sections, grades, streams } });
  } catch (error) {
    return next(error);
  }
}

async function listMyTeacherSubjectAssignments(req, res, next) {
  try {
    if (req.user.activeRole !== 'teacher') {
      throw new AppError('This view is only available to teachers', 403, 'TEACHER_SCOPE_REQUIRED');
    }
    const { academicYearId, termId } = req.temporalContext || {};
    if (!academicYearId || !termId) {
      throw new AppError('Select an academic year and term', 400, 'TERM_REQUIRED');
    }
    const where = {
      teacher_id: req.user.id,
      academic_year_id: academicYearId,
      term_id: termId,
    };
    const sectionIds = getSectionIds(req);
    if (sectionIds) where.section_id = { [Op.in]: sectionIds.length ? sectionIds : [-1] };
    const streamIds = (req.authScope?.streamIds || []).map(Number).filter((id) => id > 0);
    if (streamIds.length) {
      where[Op.or] = [{ stream_id: null }, { stream_id: { [Op.in]: streamIds } }];
    }
    if (req.authScope?.gradeLevelIds?.length) {
      where.grade_level_id = { [Op.in]: req.authScope.gradeLevelIds };
    }

    const assignments = await TeacherSubjectAssignment.findAll({
      where,
      include: [
        { model: Subject, as: 'subject', attributes: ['id', 'code', 'name'] },
        { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name', 'section_id'] },
        {
          model: Stream,
          as: 'stream',
          attributes: ['id', 'name', 'code', 'grade_level_id'],
          include: [{ model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] }],
        },
      ],
      order: [
        [{ model: Section, as: 'section' }, 'name', 'ASC'],
        [{ model: Subject, as: 'subject' }, 'name', 'ASC'],
        [{ model: Stream, as: 'stream' }, 'name', 'ASC'],
      ],
    });
    return res.json({ success: true, data: { assignments } });
  } catch (error) {
    return next(error);
  }
}

async function listTeacherNotifications(req, res, next) {
  try {
    if (!['teacher', 'class_teacher'].includes(req.user.activeRole)) {
      throw new AppError('This view is only available to teachers', 403, 'TEACHER_SCOPE_REQUIRED');
    }
    const [notifications, unreadCount] = await Promise.all([
      TeacherNotification.findAll({
        where: { user_id: req.user.id },
        order: [['created_at', 'DESC']],
        limit: 50,
      }),
      TeacherNotification.count({ where: { user_id: req.user.id, read_at: null } }),
    ]);
    return res.json({ success: true, data: { notifications, unreadCount } });
  } catch (error) {
    return next(error);
  }
}

async function deleteTeacherNotifications(req, res, next) {
  try {
    if (!['teacher', 'class_teacher'].includes(req.user.activeRole)) {
      throw new AppError('This action is only available to teachers', 403, 'TEACHER_SCOPE_REQUIRED');
    }
    await TeacherNotification.destroy({ where: { user_id: req.user.id } });
    return res.json({ success: true, data: { notifications: [], unreadCount: 0 } });
  } catch (error) {
    return next(error);
  }
}

async function markTeacherNotificationRead(req, res, next) {
  try {
    if (!['teacher', 'class_teacher'].includes(req.user.activeRole)) {
      throw new AppError('This action is only available to teachers', 403, 'TEACHER_SCOPE_REQUIRED');
    }
    const notification = await TeacherNotification.findOne({
      where: { id: validId(req.params.notificationId, 'notification'), user_id: req.user.id },
    });
    if (!notification) throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    if (!notification.read_at) {
      await notification.update({ read_at: new Date() });
    }
    return res.json({ success: true, data: notification });
  } catch (error) {
    return next(error);
  }
}

async function validateTeacherSubject(req, input, transaction) {
  const teacherId = validId(input.teacherId, 'teacher');
  const subjectId = validId(input.subjectId, 'subject');
  const sectionId = validId(input.sectionId ?? req.authScope?.selectedSectionId, 'section');
  const gradeLevelId = validId(input.gradeLevelId, 'class');
  const streamId = input.streamId ? validId(input.streamId, 'stream') : null;
  const academicYearId = req.temporalContext.academicYearId;
  const termId = req.temporalContext.termId;
  if (!academicYearId || !termId) {
    throw new AppError('Select an academic year and term', 400, 'TERM_REQUIRED');
  }
  assertSectionScope(req, sectionId);
  const grade = await GradeLevel.findOne({
    where: { id: gradeLevelId, section_id: sectionId },
    transaction,
  });
  if (!grade) {
    throw new AppError('The selected class does not belong to this section', 400, 'CLASS_SECTION_MISMATCH');
  }
  if (req.authScope?.gradeLevelIds?.length &&
      !req.authScope.gradeLevelIds.map(Number).includes(gradeLevelId)) {
    throw new AppError('This class is outside your assigned scope', 403, 'CLASS_OUT_OF_SCOPE');
  }
  const subject = await Subject.findByPk(subjectId, { transaction });
  if (!subject || (subject.section_id && Number(subject.section_id) !== sectionId)) {
    throw new AppError('The subject is not available in this section', 400, 'SUBJECT_SECTION_MISMATCH');
  }
  if (streamId) {
    const stream = await Stream.findOne({
      where: { id: streamId, grade_level_id: gradeLevelId },
      transaction,
    });
    if (!stream) {
      throw new AppError('The selected stream is not part of this class', 400, 'STREAM_CLASS_MISMATCH');
    }
    if (req.authScope?.streamIds?.length &&
        !req.authScope.streamIds.map(Number).includes(streamId)) {
      throw new AppError('This stream is outside your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
    }
  }
  if (req.authScope?.subjectIds?.length &&
      !req.authScope.subjectIds.map(Number).includes(subjectId)) {
    throw new AppError('You can only manage teachers for your assigned subjects', 403, 'SUBJECT_OUT_OF_SCOPE');
  }
  const teacherRole = await Role.findOne({ where: { slug: 'teacher' }, transaction });
  const teacher = await User.findOne({
    where: { id: teacherId, user_type: 'STAFF', is_active: true },
    include: [{
      model: UserRole,
      as: 'userRoles',
      where: { role_id: teacherRole?.id || -1 },
      required: true,
    }],
    transaction,
  });
  if (!teacher) throw new AppError('Select an active staff member with the Teacher role', 400, 'INVALID_TEACHER');
  return {
    teacher_id: teacherId,
    subject_id: subjectId,
    section_id: sectionId,
    grade_level_id: gradeLevelId,
    stream_id: streamId,
    academic_year_id: academicYearId,
    term_id: termId,
  };
}

async function createTeacherSubjectAssignment(req, res, next) {
  try {
    const result = await sequelize.transaction(async (transaction) => {
      const values = await validateTeacherSubject(req, req.body, transaction);
      const existing = await TeacherSubjectAssignment.findOne({ where: values, transaction });
      if (existing) return { row: existing, created: false };
      let row;
      try {
        row = await TeacherSubjectAssignment.create({ ...values }, { transaction });
      } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError') {
          const found = await TeacherSubjectAssignment.findOne({ where: values, transaction });
          if (found) return { row: found, created: false };
        }
        throw err;
      }
      await TimetableSlot.update(
        { teacher_id: values.teacher_id },
        {
          where: {
            subject_id: values.subject_id,
            section_id: values.section_id,
            grade_level_id: values.grade_level_id,
            academic_year_id: values.academic_year_id,
            term_id: values.term_id,
            teacher_id: null,
            ...(values.stream_id ? { stream_id: values.stream_id } : {}),
          },
          transaction,
        }
      );
      return { row, created: true };
    });
    return res.status(result.created ? 201 : 200).json({ success: true, data: result.row });
  } catch (error) {
    return next(error);
  }
}

async function updateTeacherSubjectAssignment(req, res, next) {
  try {
    const assignment = await sequelize.transaction(async (transaction) => {
      const current = await TeacherSubjectAssignment.findByPk(validId(req.params.assignmentId, 'assignment'), { transaction });
      if (!current) throw new AppError('Teacher-subject assignment not found', 404, 'ASSIGNMENT_NOT_FOUND');
      if (
        Number(current.academic_year_id) !== Number(req.temporalContext?.academicYearId) ||
        Number(current.term_id) !== Number(req.temporalContext?.termId)
      ) {
        throw new AppError('This teacher assignment is outside the selected academic year and term', 403, 'PERIOD_OUT_OF_SCOPE');
      }
      if (!current.grade_level_id) {
        throw new AppError('Legacy section-wide assignments are archived and cannot be changed', 409, 'LEGACY_ASSIGNMENT_ARCHIVED');
      }
      const values = await validateTeacherSubject(req, {
        teacherId: req.body.teacherId ?? current.teacher_id,
        subjectId: current.subject_id,
        sectionId: current.section_id,
        gradeLevelId: current.grade_level_id,
        streamId: current.stream_id,
      }, transaction);
      const duplicate = await TeacherSubjectAssignment.findOne({
        where: {
          ...values,
          id: { [Op.ne]: current.id },
        },
        transaction,
      });
      if (duplicate) {
        throw new AppError('This teacher is already assigned to the subject and stream', 409, 'ASSIGNMENT_EXISTS');
      }
      const linkedLessons = await TimetableSlot.findAll({
        where: {
          teacher_id: current.teacher_id,
          subject_id: current.subject_id,
          section_id: current.section_id,
          grade_level_id: current.grade_level_id,
          academic_year_id: current.academic_year_id,
          term_id: current.term_id,
          ...(current.stream_id ? { stream_id: current.stream_id } : {}),
        },
        include: [
          {
            model: TimetableSession,
            as: 'session',
            include: [
              { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
              { model: Stream, as: 'stream', attributes: ['id', 'name'] },
            ],
          },
          { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
        ],
        transaction,
      });
      const previousTeacherId = Number(current.teacher_id);
      await current.update({ teacher_id: values.teacher_id }, { transaction });
      if (Number(values.teacher_id) !== previousTeacherId) {
        const subject = await Subject.findByPk(current.subject_id, { transaction });
        for (const lesson of linkedLessons) {
          await lesson.update({ teacher_id: values.teacher_id }, { transaction });
          await notifyTeacherAssignment(
            transaction,
            previousTeacherId,
            'LESSON_REASSIGNED',
            getAssignmentNotificationMessage(lesson.session, lesson.stream?.name, subject?.name, true),
            { timetableSlotId: lesson.id, sessionId: lesson.session_id, streamId: lesson.stream_id }
          );
          await notifyTeacherAssignment(
            transaction,
            values.teacher_id,
            'LESSON_ASSIGNED',
            getAssignmentNotificationMessage(lesson.session, lesson.stream?.name, subject?.name),
            { timetableSlotId: lesson.id, sessionId: lesson.session_id, streamId: lesson.stream_id }
          );
        }
        await TimetableSlot.update(
          { teacher_id: values.teacher_id },
          {
            where: {
              subject_id: current.subject_id,
              section_id: current.section_id,
              grade_level_id: current.grade_level_id,
              academic_year_id: current.academic_year_id,
              term_id: current.term_id,
              teacher_id: null,
              ...(current.stream_id ? { stream_id: current.stream_id } : {}),
            },
            transaction,
          }
        );
      }
      return current;
    });
    return res.json({ success: true, data: assignment });
  } catch (error) {
    return next(error);
  }
}

async function deleteTeacherSubjectAssignment(req, res, next) {
  try {
    const assignment = await TeacherSubjectAssignment.findByPk(validId(req.params.assignmentId, 'assignment'));
    if (!assignment) throw new AppError('Teacher-subject assignment not found', 404, 'ASSIGNMENT_NOT_FOUND');
    if (!assignment.grade_level_id) {
      throw new AppError('Legacy section-wide assignments are archived and cannot be changed', 409, 'LEGACY_ASSIGNMENT_ARCHIVED');
    }
    if (
      Number(assignment.academic_year_id) !== Number(req.temporalContext?.academicYearId) ||
      Number(assignment.term_id) !== Number(req.temporalContext?.termId)
    ) {
      throw new AppError('This teacher assignment is outside the selected academic year and term', 403, 'PERIOD_OUT_OF_SCOPE');
    }
    if (req.authScope?.subjectIds?.length &&
        !req.authScope.subjectIds.map(Number).includes(Number(assignment.subject_id))) {
      throw new AppError('You can only manage teachers for your assigned subjects', 403, 'SUBJECT_OUT_OF_SCOPE');
    }
    assertSectionScope(req, assignment.section_id);
    const grade = await GradeLevel.findOne({
      where: { id: assignment.grade_level_id, section_id: assignment.section_id },
    });
    if (!grade) {
      throw new AppError('The assignment class no longer belongs to this section', 409, 'CLASS_SECTION_MISMATCH');
    }
    if (req.authScope?.gradeLevelIds?.length &&
        !req.authScope.gradeLevelIds.map(Number).includes(Number(assignment.grade_level_id))) {
      throw new AppError('This class is outside your assigned scope', 403, 'CLASS_OUT_OF_SCOPE');
    }
    if (assignment.stream_id && req.authScope?.streamIds?.length &&
        !req.authScope.streamIds.map(Number).includes(Number(assignment.stream_id))) {
      throw new AppError('This stream is outside your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
    }
    await sequelize.transaction(async (transaction) => {
      const lockedAssignment = await TeacherSubjectAssignment.findByPk(assignment.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!lockedAssignment) {
        throw new AppError('Teacher-subject assignment not found', 404, 'ASSIGNMENT_NOT_FOUND');
      }
      const linkedLessons = await TimetableSlot.count({
        where: {
          teacher_id: lockedAssignment.teacher_id,
          subject_id: lockedAssignment.subject_id,
          section_id: lockedAssignment.section_id,
          grade_level_id: lockedAssignment.grade_level_id,
          academic_year_id: lockedAssignment.academic_year_id,
          term_id: lockedAssignment.term_id,
          ...(lockedAssignment.stream_id ? { stream_id: lockedAssignment.stream_id } : {}),
        },
        transaction,
      });
      if (linkedLessons) {
        throw new AppError('This assignment is used by existing lessons; reassign or remove those lessons first', 409, 'ASSIGNMENT_IN_USE');
      }
      await lockedAssignment.destroy({ transaction });
    });
    return res.json({ success: true, message: 'Teacher-subject assignment deleted' });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listTimetable,
  listScopedTeachers,
  createSession,
  updateSession,
  deleteSession,
  createLessonPlan,
  updateLessonPlan,
  deleteLessonPlan,
  createSessionAssignment,
  createLessonAssignment,
  createLesson,
  updateLesson,
  deleteLesson,
  recordLessonStatus,
  getLessonTimes,
  updateLessonTimes,
  listMissedOccurrences,
  listTeacherSubjectAssignments,
  listMyTeacherSubjectAssignments,
  listTeacherNotifications,
  markTeacherNotificationRead,
  deleteTeacherNotifications,
  createTeacherSubjectAssignment,
  updateTeacherSubjectAssignment,
  deleteTeacherSubjectAssignment,
};
