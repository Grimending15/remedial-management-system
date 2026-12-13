const { Op } = require('sequelize');
const bcrypt = require('bcryptjs');
const {
  sequelize,
  Student,
  StudentEnrollment,
  ParentStudent,
  User,
  AcademicYear,
  Term,
  Section,
  GradeLevel,
  Stream,
  LessonAttendance,
  TimetableSlot,
  Subject,
  Period,
  RemedialPayment,
  RemedialFeeStructure,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const { createParentsForStudent } = require('./parentService');
const { getCalendarState } = require('../academic-calendar/calendarService');

function getManageableEnrollmentWhere(streamId, authScope, activeRole) {
  const where = {};
  if (activeRole === 'class_teacher') {
    where.stream_id = { [Op.in]: authScope?.streamIds?.length ? authScope.streamIds : [-1] };
  } else if (activeRole === 'academic_chair') {
    where.grade_level_id = {
      [Op.in]: authScope?.gradeLevelIds?.length ? authScope.gradeLevelIds : [-1],
    };
  } else if (authScope && !authScope.isUnrestricted) {
    if (authScope.streamIds?.length) where.stream_id = { [Op.in]: authScope.streamIds };
    if (authScope.gradeLevelIds?.length) {
      where.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
    }
    if (authScope.sectionIds?.length) {
      where.section_id = { [Op.in]: authScope.sectionIds.filter((id) => Number(id) > 0) };
      if (!where.section_id[Op.in].length) where.section_id = { [Op.in]: [-1] };
    } else {
      where.section_id = { [Op.in]: [-1] };
    }
  }
  if (authScope?.selectedSectionId) {
    where.section_id = Number(authScope.selectedSectionId);
  }
  if (authScope?.academicYearId) {
    where.academic_year_id = Number(authScope.academicYearId);
  }
  if (streamId !== undefined && streamId !== null && streamId !== '') {
    const parsedStreamId = Number(streamId);
    if (!Number.isInteger(parsedStreamId) || parsedStreamId <= 0) {
      throw new AppError('A valid stream is required', 400, 'INVALID_STREAM_ID');
    }
    if (
      authScope &&
      !authScope.isUnrestricted &&
      authScope.streamIds?.length &&
      !authScope.streamIds.map(Number).includes(parsedStreamId)
    ) {
      throw new AppError('You can only view students in your assigned scope', 403, 'STREAM_OUT_OF_SCOPE');
    }
    where.stream_id = parsedStreamId;
  }
  return Object.keys(where).length ? where : null;
}

async function assertManageableLearner(studentId, authScope, activeRole, transaction) {
  const where = {
    student_id: Number(studentId),
    ...getManageableEnrollmentWhere(null, authScope, activeRole),
  };
  if (!authScope || authScope.isUnrestricted) {
    if (activeRole !== 'class_teacher' && activeRole !== 'academic_chair') return;
  }

  const enrollment = await StudentEnrollment.findOne({
    where,
    attributes: ['id'],
    transaction,
  });
  if (!enrollment) {
    throw new AppError('You can only manage students in your assigned scope', 403, 'STUDENT_OUT_OF_SCOPE');
  }
}

function applyScopeToEnrollmentWhere(where, authScope, temporalContext) {
  if (temporalContext?.academicYearId) {
    where.academic_year_id = temporalContext.academicYearId;
  }
  if (temporalContext?.termId) {
    where.term_id = temporalContext.termId;
  }
  if (temporalContext?.sectionId) {
    where.section_id = temporalContext.sectionId;
  }

  if (!authScope || authScope.isUnrestricted) {
    return where;
  }

  if (Array.isArray(authScope.studentIds)) {
    where.student_id = { [Op.in]: authScope.studentIds.length ? authScope.studentIds : [-1] };
    return where;
  }

  if (authScope.streamIds?.length) {
    where.stream_id = { [Op.in]: authScope.streamIds };
  } else if (authScope.gradeLevelIds?.length) {
    where.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
  } else if (authScope.sectionIds?.length) {
    where.section_id = temporalContext?.sectionId
      ? authScope.sectionIds.includes(temporalContext.sectionId)
        ? temporalContext.sectionId
        : -1
      : { [Op.in]: authScope.sectionIds };
  }

  return where;
}

async function assertStudentInScope(studentId, authScope) {
  if (!authScope || authScope.isUnrestricted) return;
  if (Array.isArray(authScope.studentIds)) {
    if (authScope.studentIds.includes(Number(studentId))) return;
    throw new AppError('You do not have access to this learner', 403, 'FORBIDDEN');
  }

  const where = { student_id: Number(studentId) };
  if (authScope.streamIds?.length) {
    where.stream_id = { [Op.in]: authScope.streamIds };
  }
  if (authScope.gradeLevelIds?.length) {
    where.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
  } else {
    if (authScope.sectionIds?.length) {
      where.section_id = { [Op.in]: authScope.sectionIds.filter((id) => Number(id) > 0) };
      if (!where.section_id[Op.in].length) where.section_id = { [Op.in]: [-1] };
    }
  }
  if (authScope.selectedSectionId) {
    where.section_id = Number(authScope.selectedSectionId);
  }
  if (
    !authScope.streamIds?.length &&
    !authScope.gradeLevelIds?.length &&
    !authScope.sectionIds?.length
  ) {
    throw new AppError('You do not have access to this learner', 403, 'FORBIDDEN');
  }

  const enrollment = await StudentEnrollment.findOne({ where, attributes: ['id'] });
  if (!enrollment) {
    throw new AppError('You do not have access to this learner', 403, 'FORBIDDEN');
  }
}

async function assertEnrollmentInScope(enrollmentId, studentId, authScope, temporalContext) {
  const where = { id: Number(enrollmentId), student_id: Number(studentId) };
  if (temporalContext?.academicYearId) where.academic_year_id = temporalContext.academicYearId;
  if (temporalContext?.termId) where.term_id = temporalContext.termId;
  if (authScope && !authScope.isUnrestricted && Array.isArray(authScope.studentIds)) {
    if (!authScope.studentIds.includes(Number(studentId))) {
      throw new AppError('You do not have access to this enrollment', 403, 'FORBIDDEN');
    }
  } else if (authScope && !authScope.isUnrestricted && authScope.streamIds?.length) {
    where.stream_id = { [Op.in]: authScope.streamIds };
    if (authScope.gradeLevelIds?.length) {
      where.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
    }
  } else if (authScope && !authScope.isUnrestricted && authScope.gradeLevelIds?.length) {
    where.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
  } else if (authScope && !authScope.isUnrestricted && authScope.sectionIds?.length) {
    where.section_id = { [Op.in]: authScope.sectionIds };
  } else if (authScope && !authScope.isUnrestricted) {
    throw new AppError('You do not have access to this enrollment', 403, 'FORBIDDEN');
  }
  if (authScope?.selectedSectionId) where.section_id = Number(authScope.selectedSectionId);

  const enrollment = await StudentEnrollment.findOne({ where, attributes: ['id'] });
  if (!enrollment) {
    throw new AppError('You do not have access to this enrollment', 403, 'FORBIDDEN');
  }
}

async function listLearners({ temporalContext, authScope, status, activeRole }) {
  const isClassTeacher = activeRole === 'class_teacher';
  const enrollmentWhere = isClassTeacher
    ? {
        stream_id: { [Op.in]: authScope?.streamIds?.length ? authScope.streamIds : [-1] },
        ...(temporalContext?.academicYearId
          ? { academic_year_id: temporalContext.academicYearId }
          : {}),
        ...(temporalContext?.sectionId ? { section_id: temporalContext.sectionId } : {}),
      }
    : applyScopeToEnrollmentWhere({}, authScope, temporalContext);
  if (status) {
    enrollmentWhere.enrollment_status = status;
  }

  const enrollments = await StudentEnrollment.findAll({
    where: enrollmentWhere,
    include: [
      {
        model: Student,
        as: 'student',
        attributes: ['id', 'admission_number', 'full_name', 'gender', 'current_status', 'returned_count'],
      },
      { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name', 'year_number'] },
      { model: Term, as: 'term', attributes: ['id', 'name', 'term_number'] },
      { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
      {
        model: GradeLevel,
        as: 'gradeLevel',
        attributes: ['id', 'grade_number', 'name', 'is_exit_grade', 'exit_type'],
      },
      { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
    ],
    order: [[{ model: Student, as: 'student' }, 'full_name', 'ASC']],
    limit: 1000,
  });

  if (!isClassTeacher) {
    return enrollments;
  }

  const latestEnrollmentByStudent = new Map();
  for (const enrollment of enrollments) {
    const current = latestEnrollmentByStudent.get(enrollment.student_id);
    const enrollmentYear = Number(enrollment.academicYear?.year_number || 0);
    const currentYear = Number(current?.academicYear?.year_number || 0);
    const enrollmentTerm = Number(enrollment.term?.term_number || 0);
    const currentTerm = Number(current?.term?.term_number || 0);
    if (
      !current ||
      enrollmentYear > currentYear ||
      (enrollmentYear === currentYear && enrollmentTerm > currentTerm) ||
      (enrollmentYear === currentYear &&
        enrollmentTerm === currentTerm &&
        enrollment.id > current.id)
    ) {
      latestEnrollmentByStudent.set(enrollment.student_id, enrollment);
    }
  }

  return [...latestEnrollmentByStudent.values()].sort((a, b) =>
    a.student.full_name.localeCompare(b.student.full_name)
  );
}

async function listManageableLearners(streamId, authScope, activeRole, temporalContext, search = '', pagination = null) {
  const enrollmentWhere = {
    ...(getManageableEnrollmentWhere(streamId, authScope, activeRole) || {}),
    ...(temporalContext?.academicYearId
      ? { academic_year_id: temporalContext.academicYearId }
      : {}),
    ...(temporalContext?.termId ? { term_id: temporalContext.termId } : {}),
  };

  const searchTerm = String(search || '').trim().replace(/[%_\\]/g, '\\$&');
  const studentWhere = searchTerm
    ? {
        [Op.or]: [
          { full_name: { [Op.like]: `%${searchTerm}%` } },
          { admission_number: { [Op.like]: `%${searchTerm}%` } },
        ],
      }
    : {};

  const query = {
    where: studentWhere,
    attributes: [
      'id',
      'admission_number',
      'full_name',
      'gender',
      'current_status',
      'returned_count',
      'notes',
      'created_at',
    ],
    include: [
      {
        model: StudentEnrollment,
        as: 'enrollments',
        ...(enrollmentWhere ? { where: enrollmentWhere, required: true } : {}),
        include: [
          { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name', 'year_number'] },
          { model: Term, as: 'term', attributes: ['id', 'name', 'term_number'] },
          { model: Section, as: 'section', attributes: ['id', 'name', 'code'] },
          { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name', 'grade_number'] },
          { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
        ],
      },
    ],
    order: [['full_name', 'ASC']],
  };

  // Optional pagination (used by the Students page, which already sends
  // page/limit): returns { students, pagination } instead of a bare array.
  // Without pagination params the legacy bare-array shape is preserved,
  // with a hard 1000-row safety cap.
  const hasPagination = pagination && pagination.page != null && pagination.limit != null;
  if (hasPagination) {
    const limit = Math.min(100, Math.max(1, Number(pagination.limit) || 10));
    const page = Math.max(1, Number(pagination.page) || 1);
    const { count, rows } = await Student.findAndCountAll({
      ...query,
      distinct: true,
      limit,
      offset: (page - 1) * limit,
    });
    return {
      students: rows,
      pagination: { page, limit, total: count, totalPages: Math.max(1, Math.ceil(count / limit)) },
    };
  }
  return Student.findAll({ ...query, limit: 1000 });
}

// Keep only parent entries the caller actually filled in. A student must
// have at least one parent; the second is optional and may be added later.
function normalizeParentInputs(parents) {
  if (!Array.isArray(parents)) return [];
  return parents.filter((parent) => (
    parent &&
    (String(parent.fullName || '').trim() ||
      String(parent.email || '').trim() ||
      String(parent.phone || '').trim())
  ));
}

async function saveLearner({
  studentId,
  admissionNumber,
  fullName,
  notes,
  enrollment,
  parents,
  authScope,
  activeRole,
}) {
  if (!admissionNumber || !String(admissionNumber).trim() || !fullName || !String(fullName).trim()) {
    throw new AppError('Admission number and full name are required', 400, 'MISSING_FIELDS');
  }

  return sequelize.transaction(async (transaction) => {
    const values = {
      admission_number: String(admissionNumber).trim(),
      full_name: String(fullName).trim(),
      notes: notes ? String(notes).trim() : null,
    };

    if (studentId) {
      const student = await Student.findByPk(studentId, { transaction });
      if (!student) {
        throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
      }
      await assertManageableLearner(studentId, authScope, activeRole, transaction);
      await student.update(values, { transaction });
      // A second parent may be added later via edit: link any supplied
      // parents (slot limit of two per student is enforced downstream).
      const additionalParents = normalizeParentInputs(parents);
      if (additionalParents.length) {
        await createParentsForStudent(additionalParents, student.id, transaction);
      }
      return student;
    }

    const { academicYearId, termId, gradeLevelId, streamId } = enrollment || {};
    if (!academicYearId || !termId || !gradeLevelId || !streamId) {
      throw new AppError('Academic year, term, class, and stream are required', 400, 'MISSING_ENROLLMENT');
    }
    const providedParents = normalizeParentInputs(parents);
    if (providedParents.length < 1 || providedParents.length > 2) {
      throw new AppError('Provide one or two parent records for the student', 400, 'INVALID_PARENT_COUNT');
    }

    const [year, term, grade, stream] = await Promise.all([
      AcademicYear.findByPk(academicYearId, { transaction }),
      Term.findOne({ where: { id: termId, academic_year_id: academicYearId }, transaction }),
      GradeLevel.findByPk(gradeLevelId, { transaction }),
      Stream.findOne({ where: { id: streamId, grade_level_id: gradeLevelId }, transaction }),
    ]);
    if (!year || !term || !grade || !stream) {
      throw new AppError('Selected enrollment details are invalid', 400, 'INVALID_ENROLLMENT');
    }
    if (
      authScope?.academicYearId &&
      Number(year.id) !== Number(authScope.academicYearId)
    ) {
      throw new AppError(
        'Students can only be enrolled in the selected academic year',
        403,
        'ACADEMIC_YEAR_OUT_OF_SCOPE'
      );
    }
    if (
      authScope?.selectedSectionId &&
      Number(grade.section_id) !== Number(authScope.selectedSectionId)
    ) {
      throw new AppError(
        'Students can only be enrolled in the selected section',
        403,
        'SECTION_OUT_OF_SCOPE'
      );
    }
    if (authScope && !authScope.isUnrestricted) {
      const selectedSection = Number(authScope.selectedSectionId || 0);
      if (selectedSection && grade.section_id !== selectedSection) {
        throw new AppError('You can only add students to the selected section', 403, 'SECTION_OUT_OF_SCOPE');
      }
      if (activeRole === 'class_teacher' && !(authScope.streamIds || []).map(Number).includes(stream.id)) {
        throw new AppError('You can only add students to your assigned stream', 403, 'STREAM_OUT_OF_SCOPE');
      }
      if (activeRole === 'academic_chair' && !(authScope.gradeLevelIds || []).map(Number).includes(grade.id)) {
        throw new AppError('You can only add students to your assigned class', 403, 'GRADE_OUT_OF_SCOPE');
      }
      if (
        !['class_teacher', 'academic_chair'].includes(activeRole) &&
        (
          (authScope.streamIds?.length && !authScope.streamIds.map(Number).includes(stream.id)) ||
          (authScope.gradeLevelIds?.length && !authScope.gradeLevelIds.map(Number).includes(grade.id)) ||
          (authScope.sectionIds?.length && !authScope.sectionIds.map(Number).includes(grade.section_id))
        )
      ) {
        throw new AppError('You can only add students within your assigned sections', 403, 'SECTION_OUT_OF_SCOPE');
      }
    }

    const student = await Student.create(values, { transaction });
    await StudentEnrollment.create(
      {
        student_id: student.id,
        academic_year_id: year.id,
        term_id: term.id,
        section_id: grade.section_id,
        grade_level_id: grade.id,
        stream_id: stream.id,
        enrollment_status: 'ACTIVE',
      },
      { transaction }
    );
    const linkedParents = await createParentsForStudent(providedParents, student.id, transaction);
    return {
      ...student.get({ plain: true }),
      parents: linkedParents.map((result) => result.parent),
    };
  });
}

async function deleteLearner(studentId, authScope, activeRole, userPassword, userId) {
  return sequelize.transaction(async (transaction) => {
    const student = await Student.findByPk(studentId, { transaction });
    if (!student) {
      throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
    }

    if (activeRole !== 'superadmin' && activeRole !== 'admin') {
      throw new AppError('Only superadmin or admin can delete students', 403, 'INSUFFICIENT_ROLE');
    }

    if (!userPassword || String(userPassword).trim() === '') {
      throw new AppError('Deletion passcode is required', 400, 'PASSCODE_REQUIRED');
    }

    const user = await User.findByPk(userId, { transaction });
    if (!user || !user.password_hash) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    const validPassword = await bcrypt.compare(String(userPassword), user.password_hash);
    if (!validPassword) {
      throw new AppError('Incorrect deletion passcode', 400, 'INVALID_PASSCODE');
    }

    await assertManageableLearner(studentId, authScope, activeRole, transaction);

    await destroyStudentRecords(studentId, transaction);
    await student.destroy({ transaction });
  });
}

async function destroyStudentRecords(studentId, transaction) {
  await LessonAttendance.destroy({ where: { student_id: studentId }, transaction });
  await RemedialPayment.destroy({ where: { student_id: studentId }, transaction });
  await ParentStudent.destroy({ where: { student_id: studentId }, transaction });
  await StudentEnrollment.update(
    { promoted_from_enrollment_id: null },
    { where: { student_id: studentId }, transaction }
  );
  await StudentEnrollment.destroy({ where: { student_id: studentId }, transaction });
}

async function deleteExitedGrade6Learners(authScope, activeRole, userPassword, userId) {
  if (activeRole !== 'superadmin' && activeRole !== 'admin') {
    throw new AppError('Only superadmin or admin can delete exited students', 403, 'INSUFFICIENT_ROLE');
  }

  if (!userPassword || String(userPassword).trim() === '') {
    throw new AppError('Deletion passcode is required', 400, 'PASSCODE_REQUIRED');
  }

  const user = await User.findByPk(userId);
  if (!user || !user.password_hash) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  const validPassword = await bcrypt.compare(String(userPassword), user.password_hash);
  if (!validPassword) {
    throw new AppError('Incorrect deletion passcode', 400, 'INVALID_PASSCODE');
  }

  const exitedLearners = await listExitedGrade6Learners(authScope);
  const studentIds = exitedLearners.map((student) => student.id);

  return sequelize.transaction(async (transaction) => {
    for (const studentId of studentIds) {
      await assertManageableLearner(studentId, authScope, activeRole, transaction);
      await destroyStudentRecords(studentId, transaction);
      await Student.destroy({ where: { id: studentId }, transaction });
    }
    return { deletedCount: studentIds.length };
  });
}

async function listExitedGrade6Learners(authScope) {
  const enrollmentWhere = {};
  if (authScope && !authScope.isUnrestricted) {
    if (authScope.streamIds?.length) {
      enrollmentWhere.stream_id = { [Op.in]: authScope.streamIds };
    } else if (authScope.gradeLevelIds?.length) {
      enrollmentWhere.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
    } else if (authScope.sectionIds?.length) {
      enrollmentWhere.section_id = { [Op.in]: authScope.sectionIds };
    } else {
      return [];
    }
    if (authScope.selectedSectionId) {
      enrollmentWhere.section_id = Number(authScope.selectedSectionId);
    }
  }

  return Student.findAll({
    where: { current_status: 'EXITED_GRADE_6' },
    attributes: ['id', 'admission_number', 'full_name', 'gender', 'current_status', 'returned_count', 'notes'],
    include: [
      {
        model: StudentEnrollment,
        as: 'enrollments',
        where: enrollmentWhere,
        required: Boolean(authScope && !authScope.isUnrestricted),
        include: [
          { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name'] },
          { model: Term, as: 'term', attributes: ['id', 'name'] },
          { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name'] },
          { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
        ],
      },
    ],
    order: [['full_name', 'ASC']],
  });
}

async function promoteLearner({
  studentId,
  fromEnrollmentId,
  targetAcademicYearId,
  targetTermId,
  targetGradeLevelId,
  targetStreamId,
  remarks,
}) {
  return sequelize.transaction(async (t) => {
    const student = await Student.findByPk(studentId, { transaction: t });
    if (!student) {
      throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
    }
    if (student.current_status === 'GRADUATED_SENIOR_SCHOOL') {
      throw new AppError(
        'Senior school graduates cannot be promoted further',
        400,
        'ALREADY_GRADUATED'
      );
    }

    const fromEnrollment = await StudentEnrollment.findOne({
      where: { id: fromEnrollmentId, student_id: studentId },
      include: [{ model: GradeLevel, as: 'gradeLevel' }],
      transaction: t,
    });
    if (!fromEnrollment) {
      throw new AppError('Source enrollment not found', 404, 'ENROLLMENT_NOT_FOUND');
    }

    const targetGrade = await GradeLevel.findByPk(targetGradeLevelId, { transaction: t });
    if (!targetGrade) {
      throw new AppError('Target grade level not found', 404, 'GRADE_NOT_FOUND');
    }

    // Promotion-only rule: no repeating
    if (targetGrade.grade_number <= fromEnrollment.gradeLevel.grade_number) {
      throw new AppError(
        `Promotion-only policy violation: cannot move from Grade ${fromEnrollment.gradeLevel.grade_number} to Grade ${targetGrade.grade_number}. Repeating is not allowed.`,
        400,
        'PROMOTION_ONLY_VIOLATION'
      );
    }

    const targetStream = await Stream.findOne({
      where: { id: targetStreamId, grade_level_id: targetGrade.id },
      transaction: t,
    });
    if (!targetStream) {
      throw new AppError('Target stream does not belong to target grade', 400, 'INVALID_STREAM');
    }

    const targetTerm = await Term.findOne({
      where: { id: targetTermId, academic_year_id: targetAcademicYearId },
      transaction: t,
    });
    if (!targetTerm) {
      throw new AppError('Target term does not belong to target academic year', 400, 'INVALID_TERM');
    }

    const existingTarget = await StudentEnrollment.findOne({
      where: {
        student_id: studentId,
        academic_year_id: targetAcademicYearId,
        term_id: targetTermId,
      },
      transaction: t,
    });
    if (existingTarget) {
      throw new AppError('Student already has an enrollment for the target year and term', 409, 'DUPLICATE_ENROLLMENT');
    }

    await fromEnrollment.update(
      {
        enrollment_status: 'PROMOTED',
        remarks: remarks || `Promoted to ${targetGrade.name}`,
      },
      { transaction: t }
    );

    const newEnrollment = await StudentEnrollment.create(
      {
        student_id: studentId,
        academic_year_id: targetAcademicYearId,
        term_id: targetTermId,
        section_id: targetGrade.section_id,
        grade_level_id: targetGrade.id,
        stream_id: targetStream.id,
        enrollment_status: 'ACTIVE',
        promoted_from_enrollment_id: fromEnrollment.id,
        remarks: remarks || `Promoted from ${fromEnrollment.gradeLevel.name}`,
      },
      { transaction: t }
    );

    await student.update({ current_status: 'ACTIVE' }, { transaction: t });

    return {
      student,
      fromEnrollment,
      newEnrollment,
    };
  });
}

async function exitLearner({ studentId, enrollmentId, remarks, temporalContext }) {
  return sequelize.transaction(async (t) => {
    const student = await Student.findByPk(studentId, { transaction: t });
    if (!student) {
      throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
    }

    const enrollment = await StudentEnrollment.findOne({
      where: {
        id: enrollmentId,
        student_id: studentId,
        ...(temporalContext?.academicYearId
          ? { academic_year_id: temporalContext.academicYearId }
          : {}),
        ...(temporalContext?.termId ? { term_id: temporalContext.termId } : {}),
      },
      include: [{ model: GradeLevel, as: 'gradeLevel' }],
      transaction: t,
    });
    if (!enrollment) {
      throw new AppError('Enrollment not found', 404, 'ENROLLMENT_NOT_FOUND');
    }

    const gradeNum = enrollment.gradeLevel.grade_number;
    if (gradeNum !== 6 && gradeNum !== 9) {
      throw new AppError(
        `Only Grade 6 and Grade 9 are valid exit grades. Grade ${gradeNum} learners must be promoted.`,
        400,
        'INVALID_EXIT_GRADE'
      );
    }

    const exitStatus = gradeNum === 9 ? 'GRADUATED_SENIOR_SCHOOL' : 'EXITED_GRADE_6';

    await enrollment.update(
      {
        enrollment_status: exitStatus,
        remarks:
          remarks ||
          (gradeNum === 9
            ? 'Graduated from Junior Secondary School (Grade 9)'
            : 'Exited at Primary Terminal Grade 6'),
      },
      { transaction: t }
    );

    await student.update(
      {
        current_status: exitStatus,
      },
      { transaction: t }
    );

    return {
      student,
      enrollment,
      exitStatus,
    };
  });
}

async function reEnrollAfterGrade6Exit({
  studentId,
  targetAcademicYearId,
  targetTermId,
  targetGradeLevelId,
  targetStreamId,
  remarks,
  temporalContext,
}) {
  return sequelize.transaction(async (t) => {
    const student = await Student.findByPk(studentId, { transaction: t });
    if (!student) {
      throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
    }

    if (student.current_status !== 'EXITED_GRADE_6') {
      throw new AppError(
        `Re-enrollment after exit is only allowed for EXITED_GRADE_6 learners (current status: ${student.current_status})`,
        400,
        'INVALID_RE_ENROLL_STATUS'
      );
    }

    const targetGrade = await GradeLevel.findByPk(targetGradeLevelId, { transaction: t });
    if (!targetGrade) {
      throw new AppError('Target grade level not found', 404, 'GRADE_NOT_FOUND');
    }
    if (targetGrade.grade_number < 7) {
      throw new AppError(
        'Returning Grade 6 exit learners must re-enroll into Grade 7 (JSS) or higher',
        400,
        'PROMOTION_ONLY_VIOLATION'
      );
    }

    const targetStream = await Stream.findOne({
      where: { id: targetStreamId, grade_level_id: targetGrade.id },
      transaction: t,
    });
    if (!targetStream) {
      throw new AppError('Target stream does not belong to target grade', 400, 'INVALID_STREAM');
    }

    const targetTerm = await Term.findOne({
      where: { id: targetTermId, academic_year_id: targetAcademicYearId },
      transaction: t,
    });
    if (!targetTerm) {
      throw new AppError('Target term does not belong to target academic year', 400, 'INVALID_TERM');
    }

    const newReturnedCount = (student.returned_count || 0) + 1;

    await student.update(
      {
        current_status: 'RE_ENROLLED_AFTER_EXIT',
        returned_count: newReturnedCount,
      },
      { transaction: t }
    );

    const newEnrollment = await StudentEnrollment.create(
      {
        student_id: studentId,
        academic_year_id: targetAcademicYearId,
        term_id: targetTermId,
        section_id: targetGrade.section_id,
        grade_level_id: targetGrade.id,
        stream_id: targetStream.id,
        enrollment_status: 'RE_ENROLLED_AFTER_EXIT',
        remarks: remarks || `Re-enrolled after Grade 6 exit (Return #${newReturnedCount})`,
      },
      { transaction: t }
    );

    return {
      student,
      newEnrollment,
    };
  });
}

async function getSyncPreview(targetAcademicYearId, targetTermId, authScope, activeRole) {
  const isSuperAdmin = activeRole === 'superadmin';
  const isAdmin = activeRole === 'admin';
  if (!isSuperAdmin && !isAdmin) {
    throw new AppError('Only superadmin or admin can preview student sync', 403, 'INSUFFICIENT_ROLE');
  }

  let currentYear = await AcademicYear.findOne({ where: { is_current: true } });
  if (!currentYear) {
    // Fall back to the date/manual current year from the calendar service
    // (is_current flags may lag behind configured dates).
    const calendarState = await getCalendarState({ synchronize: true });
    if (calendarState.currentYear?.id) {
      currentYear = await AcademicYear.findByPk(calendarState.currentYear.id);
    }
  }
  if (!currentYear) {
    throw new AppError('No current academic year found', 400, 'NO_CURRENT_YEAR');
  }

  const targetYear = await AcademicYear.findByPk(targetAcademicYearId);
  if (!targetYear) {
    throw new AppError('Target academic year not found', 404, 'TARGET_YEAR_NOT_FOUND');
  }

  const targetTerm = await Term.findOne({
    where: { id: targetTermId, academic_year_id: targetAcademicYearId },
  });
  if (!targetTerm) {
    throw new AppError('Target term not found in target academic year', 404, 'TARGET_TERM_NOT_FOUND');
  }

  const enrollmentWhere = {
    academic_year_id: currentYear.id,
    enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] },
  };
  if (authScope && !authScope.isUnrestricted) {
    if (authScope.streamIds?.length) {
      enrollmentWhere.stream_id = { [Op.in]: authScope.streamIds };
    } else if (authScope.gradeLevelIds?.length) {
      enrollmentWhere.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
    } else if (authScope.sectionIds?.length) {
      enrollmentWhere.section_id = { [Op.in]: authScope.sectionIds };
    }
  }

  const enrollments = await StudentEnrollment.findAll({
    where: enrollmentWhere,
    include: [
      { model: Student, as: 'student', attributes: ['id', 'admission_number', 'full_name', 'gender', 'current_status', 'returned_count'] },
      { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
      { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name', 'section_id', 'is_exit_grade'] },
      { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
    ],
    order: [[{ model: Student, as: 'student' }, 'full_name', 'ASC']],
  });

  const latestByStudent = new Map();
  for (const enr of enrollments) {
    const existing = latestByStudent.get(enr.student_id);
    if (!existing) latestByStudent.set(enr.student_id, enr);
  }

  const grades = await GradeLevel.findAll({ attributes: ['id', 'section_id', 'grade_number', 'name', 'is_exit_grade'] });
  const streams = await Stream.findAll({ attributes: ['id', 'grade_level_id', 'name', 'code'] });
  const gradesBySectionAndNumber = new Map(grades.map((g) => [`${g.section_id}:${g.grade_number}`, g]));
  const streamsByGrade = new Map();
  for (const s of streams) {
    const list = streamsByGrade.get(s.grade_level_id) || [];
    list.push(s);
    streamsByGrade.set(s.grade_level_id, list);
  }

  const preview = [];
  for (const [studentId, sourceEnrollment] of latestByStudent) {
    const gradeNum = Number(sourceEnrollment.gradeLevel.grade_number);
    const isExitGrade = gradeNum === 6 || gradeNum === 9;
    let promotable = !isExitGrade;
    let suggestedGrade = null;
    let suggestedStream = null;

    if (promotable) {
      suggestedGrade = gradesBySectionAndNumber.get(`${sourceEnrollment.section_id}:${gradeNum + 1}`);
      if (suggestedGrade) {
        const targetStreams = streamsByGrade.get(suggestedGrade.id) || [];
        suggestedStream =
          targetStreams.find((s) => s.name === sourceEnrollment.stream.name) ||
          (targetStreams.length === 1 ? targetStreams[0] : null);
        if (!suggestedStream) promotable = false;
      } else {
        promotable = false;
      }
    }

    preview.push({
      studentId,
      admissionNumber: sourceEnrollment.student.admission_number,
      fullName: sourceEnrollment.student.full_name,
      currentStatus: sourceEnrollment.student.current_status,
      currentGrade: sourceEnrollment.gradeLevel.name,
      currentStream: sourceEnrollment.stream.name,
      currentSection: sourceEnrollment.section.name,
      fromEnrollmentId: sourceEnrollment.id,
      promotable,
      suggestedGrade: suggestedGrade ? { id: suggestedGrade.id, name: suggestedGrade.name, grade_number: suggestedGrade.grade_number } : null,
      suggestedStream: suggestedStream ? { id: suggestedStream.id, name: suggestedStream.name, code: suggestedStream.code } : null,
      isExitGrade,
    });
  }

  return { currentYearId: currentYear.id, targetYearId: targetAcademicYearId, targetTermId, students: preview };
}

async function confirmSyncLearners(selections, targetAcademicYearId, targetTermId, authScope, activeRole, temporalContext) {
  const isSuperAdmin = activeRole === 'superadmin';
  const isAdmin = activeRole === 'admin';
  if (!isSuperAdmin && !isAdmin) {
    throw new AppError('Only superadmin or admin can confirm student sync', 403, 'INSUFFICIENT_ROLE');
  }

  if (!Array.isArray(selections) || selections.length === 0) {
    throw new AppError('No student selections provided', 400, 'NO_SELECTIONS');
  }

  const targetYear = await AcademicYear.findByPk(targetAcademicYearId);
  if (!targetYear) {
    throw new AppError('Target academic year not found', 404, 'TARGET_YEAR_NOT_FOUND');
  }

  const targetTerm = await Term.findOne({
    where: { id: targetTermId, academic_year_id: targetAcademicYearId },
  });
  if (!targetTerm) {
    throw new AppError('Target term not found in target academic year', 404, 'TARGET_TERM_NOT_FOUND');
  }

  const grades = await GradeLevel.findAll({ attributes: ['id', 'section_id', 'grade_number', 'name'] });
  const streams = await Stream.findAll({ attributes: ['id', 'grade_level_id', 'name', 'code'] });
  const gradesBySectionAndNumber = new Map(grades.map((g) => [`${g.section_id}:${g.grade_number}`, g]));
  const streamsByGrade = new Map();
  for (const s of streams) {
    const list = streamsByGrade.get(s.grade_level_id) || [];
    list.push(s);
    streamsByGrade.set(s.grade_level_id, list);
  }

  let promotedCount = 0;
  let leftCount = 0;
  const errors = [];

  return sequelize.transaction(async (transaction) => {
    for (const sel of selections) {
      try {
        const student = await Student.findByPk(sel.studentId, { transaction });
        if (!student) {
          errors.push({ studentId: sel.studentId, error: 'Student not found' });
          continue;
        }

        const sourceEnrollment = await StudentEnrollment.findOne({
          where: { id: sel.fromEnrollmentId, student_id: sel.studentId },
          include: [{ model: GradeLevel, as: 'gradeLevel' }],
          transaction,
        });
        if (!sourceEnrollment) {
          errors.push({ studentId: sel.studentId, error: 'Source enrollment not found' });
          continue;
        }

        if (!sel.promote) {
          await sourceEnrollment.update(
            { enrollment_status: 'EXITED', remarks: 'Left school - not synced to next year' },
            { transaction }
          );
          await student.update({ current_status: 'EXITED' }, { transaction });
          leftCount += 1;
          continue;
        }

        const sourceGradeNumber = Number(sourceEnrollment.gradeLevel.grade_number);
        const targetGrade = gradesBySectionAndNumber.get(`${sourceEnrollment.section_id}:${sourceGradeNumber + 1}`);
        if (!targetGrade) {
          errors.push({ studentId: sel.studentId, error: 'Next grade not configured' });
          continue;
        }

        const targetStreamId = sel.targetStreamId;
        const targetStream = streamsByGrade.get(targetGrade.id)?.find((s) => Number(s.id) === Number(targetStreamId));
        if (!targetStream) {
          errors.push({ studentId: sel.studentId, error: 'Target stream not found' });
          continue;
        }

        const existingTarget = await StudentEnrollment.findOne({
          where: {
            student_id: sel.studentId,
            academic_year_id: targetAcademicYearId,
            term_id: targetTermId,
          },
          transaction,
        });
        if (existingTarget) {
          errors.push({ studentId: sel.studentId, error: 'Already enrolled in target year/term' });
          continue;
        }

        await sourceEnrollment.update(
          { enrollment_status: 'PROMOTED', remarks: `Promoted to ${targetGrade.name}` },
          { transaction }
        );

        await StudentEnrollment.create(
          {
            student_id: sel.studentId,
            academic_year_id: targetAcademicYearId,
            term_id: targetTermId,
            section_id: targetGrade.section_id,
            grade_level_id: targetGrade.id,
            stream_id: targetStream.id,
            enrollment_status: 'ACTIVE',
            promoted_from_enrollment_id: sourceEnrollment.id,
            remarks: `Promoted from ${sourceEnrollment.gradeLevel.name}`,
          },
          { transaction }
        );

        await student.update({ current_status: 'ACTIVE' }, { transaction });
        promotedCount += 1;
      } catch (err) {
        errors.push({ studentId: sel.studentId, error: err.message });
      }
    }

    return { promotedCount, leftCount, errors };
  });
}

async function getLearnerRetainedHistory(studentId, authScope) {
  await assertStudentInScope(studentId, authScope);

  const student = await Student.findByPk(studentId, {
    attributes: ['id', 'admission_number', 'full_name', 'gender', 'current_status', 'returned_count', 'notes', 'created_at'],
    include: [
      {
        model: ParentStudent,
        as: 'parentLinks',
        include: [
          {
            model: User,
            as: 'parent',
            attributes: ['id', 'full_name', 'email', 'phone'],
          },
        ],
      },
    ],
  });

  if (!student) {
    throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
  }

  const enrollmentWhere = { student_id: studentId };
  const attendanceSlotWhere = {};
  const feeWhere = {};
  if (authScope && !authScope.isUnrestricted && !Array.isArray(authScope.studentIds)) {
    if (authScope.streamIds?.length) {
      enrollmentWhere.stream_id = { [Op.in]: authScope.streamIds };
      attendanceSlotWhere.stream_id = { [Op.in]: authScope.streamIds };
    } else if (authScope.gradeLevelIds?.length) {
      enrollmentWhere.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
      attendanceSlotWhere.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
      feeWhere.grade_level_id = { [Op.in]: authScope.gradeLevelIds };
    } else if (authScope.sectionIds?.length) {
      enrollmentWhere.section_id = { [Op.in]: authScope.sectionIds };
      attendanceSlotWhere.section_id = { [Op.in]: authScope.sectionIds };
      feeWhere.section_id = { [Op.in]: authScope.sectionIds };
    }
    if (authScope?.selectedSectionId) {
      enrollmentWhere.section_id = Number(authScope.selectedSectionId);
      attendanceSlotWhere.section_id = Number(authScope.selectedSectionId);
    }
  }

  const enrollments = await StudentEnrollment.findAll({
    where: enrollmentWhere,
    include: [
      { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name', 'year_number', 'status'] },
      { model: Term, as: 'term', attributes: ['id', 'name', 'term_number', 'status'] },
      { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
      { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name', 'is_exit_grade'] },
      { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
    ],
    order: [
      [{ model: AcademicYear, as: 'academicYear' }, 'year_number', 'ASC'],
      [{ model: Term, as: 'term' }, 'term_number', 'ASC'],
    ],
  });
  if (authScope && !authScope.isUnrestricted) {
    const visibleGradeIds = [...new Set(enrollments.map((enrollment) => enrollment.grade_level_id))];
    feeWhere.grade_level_id = { [Op.in]: visibleGradeIds.length ? visibleGradeIds : [-1] };
  }
  const enrollmentTerms = enrollments.map((enrollment) => ({
    academic_year_id: enrollment.academic_year_id,
    term_id: enrollment.term_id,
  }));
  const paymentWhere = { student_id: studentId };
  if (authScope && !authScope.isUnrestricted) {
    paymentWhere[Op.or] = enrollmentTerms.length ? enrollmentTerms : [{ id: -1 }];
  }

  const [attendances, payments, feeStructures] = await Promise.all([
    LessonAttendance.findAll({
      where: { student_id: studentId },
      include: [
        { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name'] },
        { model: Term, as: 'term', attributes: ['id', 'name'] },
        {
          model: TimetableSlot,
          as: 'timetableSlot',
          ...(Object.keys(attendanceSlotWhere).length
            ? { where: attendanceSlotWhere, required: true }
            : {}),
          include: [
            { model: Subject, as: 'subject', attributes: ['id', 'code', 'name'] },
            { model: Period, as: 'period', attributes: ['id', 'name', 'start_time', 'end_time'] },
          ],
        },
      ],
      order: [['attendance_date', 'DESC']],
    }),
    RemedialPayment.findAll({
      where: paymentWhere,
      include: [
        { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name'] },
        { model: Term, as: 'term', attributes: ['id', 'name'] },
      ],
      order: [['paid_at', 'DESC']],
    }),
    RemedialFeeStructure.findAll({
      where: feeWhere,
      include: [
        { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name'] },
        { model: Term, as: 'term', attributes: ['id', 'name'] },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name'] },
      ],
    }),
  ]);

  return {
    student,
    enrollments,
    attendances,
    payments,
    feeStructures,
  };
}

module.exports = {
  listLearners,
  assertStudentInScope,
  assertEnrollmentInScope,
  listManageableLearners,
  saveLearner,
  deleteLearner,
  deleteExitedGrade6Learners,
  listExitedGrade6Learners,
  promoteLearner,
  exitLearner,
  reEnrollAfterGrade6Exit,
  getLearnerRetainedHistory,
  getSyncPreview,
  confirmSyncLearners,
};
