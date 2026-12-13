const { Op } = require('sequelize');
const {
  Student,
  StudentEnrollment,
  GradeLevel,
  Stream,
  Term,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');

async function progressCohortToNextYear(sourceYearId, targetYearId, targetTermId, transaction) {
  const [enrollments, grades, streams] = await Promise.all([
    StudentEnrollment.findAll({
      where: {
        academic_year_id: sourceYearId,
        enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] },
      },
      include: [
        { model: Student, as: 'student', attributes: ['id', 'current_status'] },
        { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'name', 'grade_number', 'section_id'] },
        { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
        { model: Term, as: 'term', attributes: ['id', 'term_number'] },
      ],
      order: [[{ model: Term, as: 'term' }, 'term_number', 'DESC'], ['id', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    }),
    GradeLevel.findAll({
      attributes: ['id', 'section_id', 'grade_number', 'name'],
      transaction,
    }),
    Stream.findAll({
      attributes: ['id', 'grade_level_id', 'name', 'code'],
      order: [['id', 'ASC']],
      transaction,
    }),
  ]);

  const latestEnrollmentByStudent = new Map();
  for (const enrollment of enrollments) {
    if (!enrollment.student || !enrollment.gradeLevel || !enrollment.stream) {
      throw new AppError(
        `Enrollment ${enrollment.id} is missing its student, class, or stream`,
        409,
        'INVALID_SOURCE_ENROLLMENT'
      );
    }
    if (!latestEnrollmentByStudent.has(enrollment.student_id)) {
      latestEnrollmentByStudent.set(enrollment.student_id, enrollment);
    }
  }

  const gradesBySectionAndNumber = new Map(
    grades.map((grade) => [`${grade.section_id}:${grade.grade_number}`, grade])
  );
  const streamsByGrade = new Map();
  for (const stream of streams) {
    const gradeStreams = streamsByGrade.get(stream.grade_level_id) || [];
    gradeStreams.push(stream);
    streamsByGrade.set(stream.grade_level_id, gradeStreams);
  }

  let promotedCount = 0;
  let gradeSixExitCount = 0;
  let graduateCount = 0;

  for (const [studentId, sourceEnrollment] of latestEnrollmentByStudent) {
    const sourceGradeNumber = Number(sourceEnrollment.gradeLevel.grade_number);
    let targetStatus = 'PROMOTED';
    let nextStudentStatus = 'ACTIVE';
    let targetGrade = null;
    let targetStream = null;

    if (sourceGradeNumber !== 6 && sourceGradeNumber !== 9) {
      targetGrade = gradesBySectionAndNumber.get(
        `${sourceEnrollment.section_id}:${sourceGradeNumber + 1}`
      );
      if (!targetGrade) {
        throw new AppError(
          `No next grade is configured after ${sourceEnrollment.gradeLevel.name}`,
          409,
          'NEXT_GRADE_NOT_CONFIGURED'
        );
      }
      const targetStreams = streamsByGrade.get(targetGrade.id) || [];
      targetStream =
        targetStreams.find((stream) => stream.name === sourceEnrollment.stream.name) ||
        (targetStreams.length === 1 ? targetStreams[0] : null);
      if (!targetStream) {
        throw new AppError(
          `A matching stream must be configured for ${targetGrade.name}`,
          409,
          'NEXT_STREAM_NOT_CONFIGURED'
        );
      }
    }

    const existingTarget = await StudentEnrollment.findOne({
      where: {
        student_id: studentId,
        academic_year_id: targetYearId,
        term_id: targetTermId,
      },
      include: [{ model: GradeLevel, as: 'gradeLevel', attributes: ['grade_number'] }],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (existingTarget) {
      if (sourceGradeNumber === 6 || sourceGradeNumber === 9) {
        throw new AppError(
          `Grade ${sourceGradeNumber} learners must exit instead of receiving a target-year enrollment`,
          409,
          'EXIT_GRADE_ENROLLMENT_CONFLICT'
        );
      }
      const existingGradeNumber = Number(existingTarget.gradeLevel?.grade_number || 0);
      if (existingGradeNumber <= sourceGradeNumber) {
        throw new AppError(
          `Existing enrollment for student ${studentId} would repeat or move the learner to a previous grade`,
          409,
          'PROMOTION_ONLY_VIOLATION'
        );
      }
      if (targetGrade && existingGradeNumber !== Number(targetGrade.grade_number)) {
        throw new AppError(
          `Existing enrollment for student ${studentId} skips the next grade`,
          409,
          'PROMOTION_ONLY_VIOLATION'
        );
      }
      targetStatus = 'PROMOTED';
      nextStudentStatus = existingTarget.enrollment_status === 'GRADUATED_SENIOR_SCHOOL'
        ? 'GRADUATED_SENIOR_SCHOOL'
        : existingTarget.enrollment_status === 'EXITED_GRADE_6'
          ? 'EXITED_GRADE_6'
          : 'ACTIVE';
      targetGrade = null;
      targetStream = null;
      promotedCount += 1;
    } else if (sourceGradeNumber === 6) {
      targetStatus = 'EXITED_GRADE_6';
      nextStudentStatus = 'EXITED_GRADE_6';
      gradeSixExitCount += 1;
    } else if (sourceGradeNumber === 9) {
      targetStatus = 'GRADUATED_SENIOR_SCHOOL';
      nextStudentStatus = 'GRADUATED_SENIOR_SCHOOL';
      graduateCount += 1;
    } else {
      promotedCount += 1;
    }

    await StudentEnrollment.update(
      { enrollment_status: targetStatus },
      {
        where: {
          student_id: studentId,
          academic_year_id: sourceYearId,
          enrollment_status: { [Op.in]: ['ACTIVE', 'RE_ENROLLED_AFTER_EXIT'] },
        },
        transaction,
      }
    );

    if (targetGrade && !existingTarget) {
      await StudentEnrollment.create(
        {
          student_id: studentId,
          academic_year_id: targetYearId,
          term_id: targetTermId,
          section_id: targetGrade.section_id,
          grade_level_id: targetGrade.id,
          stream_id: targetStream.id,
          enrollment_status: 'ACTIVE',
          promoted_from_enrollment_id: sourceEnrollment.id,
          remarks: `Automatically promoted from ${sourceEnrollment.gradeLevel.name}`,
        },
        { transaction }
      );
    }

    await Student.update(
      { current_status: nextStudentStatus },
      { where: { id: studentId }, transaction }
    );
  }

  return { promotedCount, gradeSixExitCount, graduateCount };
}

module.exports = { progressCohortToNextYear };
