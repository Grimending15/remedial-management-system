const { Op } = require('sequelize');
const {
  GradeLevel,
  Stream,
  Subject,
  Period,
  Section,
  AcademicYear,
  User,
  UserRole,
  UserSection,
  Role,
  TimetableSlot,
  TimetableSession,
  LessonTemplate,
  TeacherSubjectAssignment,
  RemedialFeeStructure,
  ClassTeacherAssignment,
  AcademicChairAssignment,
  PanelHeadAssignment,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const { removeTimetableHistory, removeEnrollments } = require('../remedial/timetableCleanup');

function getAllowedSectionIds(req) {
  if (!req.authScope) return null;
  if (req.authScope.isUnrestricted) {
    return req.authScope.selectedSectionId ? [Number(req.authScope.selectedSectionId)] : null;
  }
  return (req.authScope.sectionIds || []).filter((id) => Number(id) > 0);
}

function assertSectionAccess(req, sectionId) {
  if (
    req.authScope?.selectedSectionId &&
    Number(req.authScope.selectedSectionId) !== Number(sectionId)
  ) {
    throw new AppError('You can only manage records in the selected section', 403, 'SECTION_OUT_OF_SCOPE');
  }
  if (!req.authScope || req.authScope.isUnrestricted) return;
  const allowedSectionIds = getAllowedSectionIds(req) || [];
  if (!allowedSectionIds.includes(Number(sectionId))) {
    throw new AppError('You can only manage records in your assigned sections', 403, 'SECTION_OUT_OF_SCOPE');
  }
}

function assertGradeAccess(req, grade) {
  if (
    req.authScope?.selectedSectionId &&
    Number(grade.section_id) !== Number(req.authScope.selectedSectionId)
  ) {
    throw new AppError('You can only manage classes in the selected section', 403, 'GRADE_OUT_OF_SCOPE');
  }
  if (!req.authScope || req.authScope.isUnrestricted) return;
  const allowedGrades = (req.authScope.gradeLevelIds || []).map(Number);
  if (!allowedGrades.includes(Number(grade.id))) {
    throw new AppError('You can only manage classes in your assigned scope', 403, 'GRADE_OUT_OF_SCOPE');
  }
}

async function validateAssignee(
  userId,
  roleSlug,
  transaction,
  currentTargetId = null,
  academicYearId = null,
  expectedSectionId = null
) {
  if (userId === undefined || userId === null || userId === '') return null;

  const id = Number(userId);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError('Invalid staff assignment', 400, 'INVALID_ASSIGNMENT');
  }

  const [user, roleAssignment] = await Promise.all([
    User.findOne({
      where: { id, user_type: 'STAFF', is_active: true },
      transaction,
    }),
    UserRole.findOne({
      where: { user_id: id },
      include: [{ model: Role, as: 'role', where: { slug: roleSlug }, attributes: [] }],
      transaction,
    }),
  ]);
  if (!user || !roleAssignment) {
    throw new AppError(
      `Select an active staff account with the ${roleSlug.replace('_', ' ')} role`,
      400,
      'INVALID_ASSIGNMENT'
    );
  }

  const isChair = roleSlug === 'academic_chair';
  const Assignment = isChair ? AcademicChairAssignment : ClassTeacherAssignment;
  const targetField = isChair ? 'grade_level_id' : 'stream_id';
  const assignmentWhere = { user_id: id };
  if (!isChair) {
    if (!academicYearId) {
      throw new AppError('An active academic year is required for class teacher assignments', 400, 'ACADEMIC_YEAR_REQUIRED');
    }
    assignmentWhere.academic_year_id = academicYearId;
  }
  if (currentTargetId) {
    assignmentWhere[targetField] = { [Op.ne]: currentTargetId };
  }
  const existingAssignment = await Assignment.findOne({
    where: assignmentWhere,
    transaction,
  });
  if (existingAssignment) {
    const targetName = isChair ? 'class' : 'stream';
    throw new AppError(
      `This ${roleSlug.replace('_', ' ')} is already assigned to another ${targetName}`,
      409,
      'ASSIGNEE_ALREADY_ASSIGNED'
    );
  }
  if (isChair && expectedSectionId) {
    const inSection = await UserSection.findOne({
      where: { user_id: id, section_id: Number(expectedSectionId) },
      attributes: ['user_id'],
      transaction,
    });
    if (!inSection) {
      throw new AppError('Select an academic chair from this section', 400, 'CHAIR_SECTION_MISMATCH');
    }
  }

  return id;
}

async function replaceGradeChair(grade, userId, transaction) {
  await AcademicChairAssignment.destroy({
    where: { grade_level_id: grade.id },
    transaction,
  });
  if (userId) {
    await AcademicChairAssignment.create(
      {
        user_id: userId,
        section_id: grade.section_id,
        grade_level_id: grade.id,
      },
      { transaction }
    );
  }
}

async function replaceStreamTeacher(stream, grade, userId, academicYearId, transaction) {
  await ClassTeacherAssignment.destroy({
    where: { stream_id: stream.id, academic_year_id: academicYearId },
    transaction,
  });
  if (userId) {
    await ClassTeacherAssignment.create(
      {
        user_id: userId,
        section_id: grade.section_id,
        grade_level_id: grade.id,
        stream_id: stream.id,
        academic_year_id: academicYearId,
      },
      { transaction }
    );
  }
}

async function getRequestedAcademicYearId(req) {
  if (req.temporalContext?.academicYearId) {
    return Number(req.temporalContext.academicYearId);
  }
  const rawYearId = req.headers['x-academic-year-id'] || req.query.academicYearId;
  if (rawYearId && (!Number.isInteger(Number(rawYearId)) || Number(rawYearId) < 1)) {
    throw new AppError('Invalid academic year scope', 400, 'INVALID_ACADEMIC_YEAR');
  }
  const year = rawYearId
    ? await AcademicYear.findByPk(Number(rawYearId), { attributes: ['id'] })
    : await AcademicYear.findOne({ where: { is_current: true }, attributes: ['id'] });
  if (rawYearId && !year) {
    throw new AppError('Requested academic year not found', 404, 'ACADEMIC_YEAR_NOT_FOUND');
  }
  return year?.id || null;
}

async function getAssignmentOptions(req, res, next) {
  try {
    const academicYearId = await getRequestedAcademicYearId(req);
    const allowedSectionIds = getAllowedSectionIds(req);
    const [chairRole, teacherRole] = await Promise.all([
      Role.findOne({ where: { slug: 'academic_chair' } }),
      Role.findOne({ where: { slug: 'class_teacher' } }),
    ]);
    if (!chairRole || !teacherRole) {
      return next(new AppError('Staff assignment roles are not configured', 500, 'ROLE_NOT_CONFIGURED'));
    }

    const getStaffWithRole = (roleId) =>
      User.findAll({
        where: { user_type: 'STAFF', is_active: true },
        attributes: ['id', 'full_name'],
        include: [
          {
            model: UserRole,
            as: 'userRoles',
            where: { role_id: roleId },
            attributes: [],
            required: true,
          },
          {
            model: UserSection,
            as: 'userSections',
            ...(allowedSectionIds
              ? {
                  where: {
                    section_id: {
                      [Op.in]: allowedSectionIds.length ? allowedSectionIds : [-1],
                    },
                  },
                }
              : {}),
            attributes: ['section_id'],
            required: Boolean(allowedSectionIds),
          },
        ],
        order: [['full_name', 'ASC']],
      });

    const [academicChairs, classTeachers, chairAssignments, classTeacherAssignments] =
      await Promise.all([
        getStaffWithRole(chairRole.id),
        getStaffWithRole(teacherRole.id),
        AcademicChairAssignment.findAll({
          ...(allowedSectionIds ? {
            where: {
              section_id: { [Op.in]: allowedSectionIds.length ? allowedSectionIds : [-1] },
            },
          } : {}),
          attributes: ['grade_level_id', 'user_id'],
          include: [{ model: User, as: 'user', attributes: ['id', 'full_name'] }],
        }),
        ClassTeacherAssignment.findAll({
          where: {
            ...(academicYearId
              ? {
                  [Op.or]: [
                    { academic_year_id: academicYearId },
                    { academic_year_id: null },
                  ],
                }
              : {}),
            ...(allowedSectionIds
              ? { section_id: { [Op.in]: allowedSectionIds.length ? allowedSectionIds : [-1] } }
              : {}),
          },
          attributes: ['stream_id', 'user_id'],
          include: [{ model: User, as: 'user', attributes: ['id', 'full_name'] }],
        }),
      ]);

    return res.json({
      success: true,
      data: { academicChairs, classTeachers, chairAssignments, classTeacherAssignments },
    });
  } catch (err) {
    return next(err);
  }
}

async function getAcademicsReference(req, res, next) {
  try {
    const allowedSectionIds = getAllowedSectionIds(req);
    const gradeWhere = {};
    const subjectWhere = {};
    const sectionWhere = {};
    const streamWhere = {};
    if (allowedSectionIds) {
      const selectedSection = req.authScope.selectedSectionId;
      const scopedSectionIds = selectedSection ? [selectedSection] : allowedSectionIds;
      gradeWhere.section_id = { [Op.in]: scopedSectionIds.length ? scopedSectionIds : [-1] };
      subjectWhere[Op.or] = [
        { section_id: { [Op.in]: scopedSectionIds.length ? scopedSectionIds : [-1] } },
        { section_id: null },
      ];
      sectionWhere.id = { [Op.in]: scopedSectionIds.length ? scopedSectionIds : [-1] };
      if (req.authScope.gradeLevelIds?.length) {
        gradeWhere.id = { [Op.in]: req.authScope.gradeLevelIds };
      }
      if (req.authScope.streamIds?.length) {
        streamWhere.id = { [Op.in]: req.authScope.streamIds };
      }
      if (req.authScope.subjectIds?.length) {
        subjectWhere.id = { [Op.in]: req.authScope.subjectIds };
      }
    }
    const [grades, subjects, periods, sections] = await Promise.all([
      GradeLevel.findAll({
        where: gradeWhere,
        order: [['grade_number', 'ASC']],
        include: [
          { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
          {
            model: Stream,
            as: 'streams',
            ...(Object.keys(streamWhere).length ? { where: streamWhere, required: false } : {}),
            attributes: ['id', 'name', 'code', 'grade_level_id'],
          },
        ],
      }),
      Subject.findAll({
        where: subjectWhere,
        order: [['name', 'ASC']],
        include: [{ model: Section, as: 'section', attributes: ['id', 'name', 'code'] }],
      }),
      Period.findAll({ order: [['order_index', 'ASC']] }),
      Section.findAll({ where: sectionWhere, order: [['id', 'ASC']] }),
    ]);
    return res.json({
      success: true,
      data: { grades, subjects, periods, sections },
    });
  } catch (err) {
    return next(err);
  }
}

async function getPanelHeadOptions(req, res, next) {
  try {
    const academicYearId = await getRequestedAcademicYearId(req);
    const panelHeadRole = await Role.findOne({ where: { slug: 'panel_head' }, attributes: ['id'] });
    if (!panelHeadRole) throw new AppError('Panel Head role is not configured', 500, 'ROLE_NOT_CONFIGURED');

    const allowedSectionIds = getAllowedSectionIds(req);
    const assignmentWhere = {};
    if (allowedSectionIds) {
      assignmentWhere.section_id = { [Op.in]: allowedSectionIds.length ? allowedSectionIds : [-1] };
    }
    if (academicYearId) {
      assignmentWhere[Op.or] = [
        { academic_year_id: null },
        { academic_year_id: academicYearId },
      ];
    }

    const [panelHeads, assignments] = await Promise.all([
      User.findAll({
        where: { user_type: 'STAFF', is_active: true },
        attributes: ['id', 'full_name'],
        include: [{
          model: UserRole,
          as: 'userRoles',
          where: { role_id: panelHeadRole.id },
          attributes: [],
          required: true,
        }],
        order: [['full_name', 'ASC']],
      }),
      PanelHeadAssignment.findAll({
        where: assignmentWhere,
        include: [
          { model: User, as: 'user', attributes: ['id', 'full_name'] },
          { model: Subject, as: 'subject', attributes: ['id', 'name'] },
          { model: Section, as: 'section', attributes: ['id', 'name', 'code'] },
        ],
        order: [[{ model: User, as: 'user' }, 'full_name', 'ASC']],
      }),
    ]);

    return res.json({ success: true, data: { panelHeads, assignments } });
  } catch (err) {
    return next(err);
  }
}

async function validatePanelHead(panelHeadId, transaction, subjectId = null) {
  if (panelHeadId === null || panelHeadId === undefined || panelHeadId === '') return null;
  const id = Number(panelHeadId);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError('Select a valid Panel Head', 400, 'INVALID_PANEL_HEAD');
  }
  const role = await Role.findOne({ where: { slug: 'panel_head' }, attributes: ['id'], transaction });
  if (!role) throw new AppError('Panel Head role is not configured', 500, 'ROLE_NOT_CONFIGURED');
  const user = await User.findOne({
    where: { id, user_type: 'STAFF', is_active: true },
    include: [{
      model: UserRole,
      as: 'userRoles',
      where: { role_id: role.id },
      attributes: [],
      required: true,
    }],
    transaction,
  });
  if (!user) throw new AppError('Select an active user with the Panel Head role', 400, 'INVALID_PANEL_HEAD');
  const otherSubjectAssignment = await PanelHeadAssignment.findOne({
    where: {
      user_id: id,
      ...(subjectId ? { subject_id: { [Op.ne]: Number(subjectId) } } : {}),
    },
    attributes: ['id'],
    transaction,
  });
  if (otherSubjectAssignment) {
    throw new AppError('This teacher is already a panel head for another subject. A panel head can only head one subject.', 409, 'PANEL_HEAD_SUBJECT_LIMIT');
  }
  return id;
}

async function saveSubject(req, res, next) {
  try {
    const subjectId = req.params.subjectId ? Number(req.params.subjectId) : null;
    const { name, code, sectionId, panelHeadId, panelHeads } = req.body;
    const hasPanelHeadInput = Object.prototype.hasOwnProperty.call(req.body, 'panelHeadId');
    const cleanName = name ? String(name).trim() : '';
    const cleanCode = code ? String(code).trim().toUpperCase() : '';

    if (!cleanName || !cleanCode) {
      return next(new AppError('Subject name and code are required', 400, 'MISSING_FIELDS'));
    }

    const subject = await Subject.sequelize.transaction(async (transaction) => {
      let section = null;
      if (sectionId !== undefined && sectionId !== null && sectionId !== '') {
        section = await Section.findByPk(Number(sectionId), { transaction });
        if (!section) throw new AppError('Section not found', 404, 'SECTION_NOT_FOUND');
        assertSectionAccess(req, section.id);
      }

      const current = subjectId
        ? await Subject.findByPk(subjectId, { transaction, lock: transaction.LOCK.UPDATE })
        : null;
      if (subjectId && !current) throw new AppError('Subject not found', 404, 'SUBJECT_NOT_FOUND');
      const oldSectionId = current?.section_id || null;
      if (current?.section_id) assertSectionAccess(req, current.section_id);

      const selectedPanelHeadId = hasPanelHeadInput
        ? await validatePanelHead(panelHeadId, transaction, subjectId)
        : null;
      const panelHeadEntries = [];
      if (Array.isArray(panelHeads)) {
        for (const entry of panelHeads) {
          const entrySectionId = Number(entry?.sectionId);
          if (!Number.isInteger(entrySectionId) || entrySectionId < 1) {
            throw new AppError('Select a valid section for this panel head', 400, 'INVALID_SECTION');
          }
          assertSectionAccess(req, entrySectionId);
          const entrySection = await Section.findByPk(entrySectionId, { transaction });
          if (!entrySection) throw new AppError('Section not found', 404, 'SECTION_NOT_FOUND');
          const entryPanelHeadId = await validatePanelHead(entry.panelHeadId ?? null, transaction, subjectId);
          panelHeadEntries.push({ sectionId: entrySectionId, panelHeadId: entryPanelHeadId });
        }
      }
      if (selectedPanelHeadId && !section) {
        throw new AppError('Choose a section before assigning a Panel Head', 400, 'SECTION_REQUIRED');
      }

      const savedSubject = current
        ? await current.update({
            name: cleanName,
            code: cleanCode,
            section_id: section ? section.id : null,
          }, { transaction })
        : await Subject.create({
            name: cleanName,
            code: cleanCode,
            section_id: section ? section.id : null,
          }, { transaction });

      const sectionChanged = current &&
        Number(oldSectionId || 0) !== Number(section?.id || 0);
      if (sectionChanged) {
        await PanelHeadAssignment.destroy({ where: { subject_id: savedSubject.id }, transaction });
      } else if (panelHeadEntries.length) {
        for (const entry of panelHeadEntries) {
          await PanelHeadAssignment.destroy({
            where: { subject_id: savedSubject.id, section_id: entry.sectionId },
            transaction,
          });
          if (entry.panelHeadId) {
            await PanelHeadAssignment.create({
              user_id: entry.panelHeadId,
              section_id: entry.sectionId,
              subject_id: savedSubject.id,
              academic_year_id: null,
            }, { transaction });
          }
        }
      } else if (hasPanelHeadInput && section) {
        await PanelHeadAssignment.destroy({
          where: { subject_id: savedSubject.id, section_id: section.id },
          transaction,
        });
      }
      if (!panelHeadEntries.length && selectedPanelHeadId) {
        await PanelHeadAssignment.create({
          user_id: selectedPanelHeadId,
          section_id: section.id,
          subject_id: savedSubject.id,
          academic_year_id: null,
        }, { transaction });
      }
      return savedSubject;
    });
    return res.status(subjectId ? 200 : 201).json({ success: true, data: subject });
  } catch (err) {
    return next(err);
  }
}

async function deleteSubject(req, res, next) {
  try {
    const subject = await Subject.findByPk(req.params.subjectId);
    if (!subject) return next(new AppError('Subject not found', 404, 'SUBJECT_NOT_FOUND'));
    if (subject.section_id) assertSectionAccess(req, subject.section_id);

    await Subject.sequelize.transaction(async (transaction) => {
      const slots = await TimetableSlot.findAll({
        where: { subject_id: subject.id },
        attributes: ['id'],
        transaction,
      });
      const slotIds = slots.map((s) => s.id);
      await removeTimetableHistory(slotIds, transaction);
      await Promise.all([
        TimetableSlot.destroy({ where: { subject_id: subject.id }, transaction }),
        TeacherSubjectAssignment.destroy({ where: { subject_id: subject.id }, transaction }),
        PanelHeadAssignment.destroy({ where: { subject_id: subject.id }, transaction }),
      ]);
      await subject.destroy({ transaction });
    });

    return res.json({ success: true, message: 'Subject deleted' });
  } catch (err) {
    return next(err);
  }
}

async function createGradeLevel(req, res, next) {
  try {
    const { sectionId, gradeNumber, name, academicChairId, attendsRemedial } = req.body;
    if (!sectionId || !gradeNumber) {
      return next(new AppError('sectionId and gradeNumber are required', 400, 'MISSING_FIELDS'));
    }
    const gNum = Number(gradeNumber);
    if (!Number.isInteger(gNum) || gNum < 1 || gNum > 12) {
      return next(new AppError('Select a valid class ID', 400, 'INVALID_GRADE_NUMBER'));
    }
    const derivedName = name ? String(name).trim() : `Grade ${gNum}`;
    assertSectionAccess(req, Number(sectionId));
    const isExit = gNum === 6 || gNum === 9;
    const exitType = gNum === 6 ? 'GRADE_6_EXIT' : gNum === 9 ? 'GRADE_9_SENIOR_EXIT' : 'NONE';

    const created = await GradeLevel.sequelize.transaction(async (transaction) => {
      const chairId = await validateAssignee(academicChairId, 'academic_chair', transaction, null, null, Number(sectionId));
      const createdGrade = await GradeLevel.create(
        {
          section_id: Number(sectionId),
          grade_number: gNum,
          name: derivedName,
          is_exit_grade: isExit,
          exit_type: exitType,
          attends_remedial: attendsRemedial === undefined ? true : Boolean(attendsRemedial),
        },
        { transaction }
      );
      await replaceGradeChair(createdGrade, chairId, transaction);
      return createdGrade;
    });
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return next(err);
  }
}

async function updateGradeLevel(req, res, next) {
  try {
    const { name, sectionId, academicChairId } = req.body;
    const grade = await GradeLevel.sequelize.transaction(async (transaction) => {
      const currentGrade = await GradeLevel.findByPk(req.params.gradeId, { transaction });
      if (!currentGrade) throw new AppError('Grade level not found', 404, 'GRADE_NOT_FOUND');
      assertGradeAccess(req, currentGrade);
      if (sectionId) assertSectionAccess(req, Number(sectionId));
      const chairId = Object.prototype.hasOwnProperty.call(req.body, 'academicChairId')
        ? await validateAssignee(
            academicChairId,
            'academic_chair',
            transaction,
            currentGrade.id,
            null,
            Number(sectionId || currentGrade.section_id)
          )
        : undefined;
      const nextGradeNumber = req.body.gradeNumber !== undefined ? Number(req.body.gradeNumber) : null;
      await currentGrade.update(
        {
          ...(name ? { name: String(name).trim() } : nextGradeNumber ? { name: `Grade ${nextGradeNumber}` } : {}),
          ...(nextGradeNumber ? { grade_number: nextGradeNumber } : {}),
          ...(sectionId ? { section_id: Number(sectionId) } : {}),
          ...(Object.prototype.hasOwnProperty.call(req.body, 'attendsRemedial')
            ? { attends_remedial: Boolean(req.body.attendsRemedial) }
            : {}),
        },
        { transaction }
      );
      if (chairId !== undefined) {
        await replaceGradeChair(currentGrade, chairId, transaction);
      } else if (sectionId) {
        await AcademicChairAssignment.update(
          { section_id: currentGrade.section_id },
          { where: { grade_level_id: currentGrade.id }, transaction }
        );
      }
      if (sectionId) {
        await ClassTeacherAssignment.update(
          { section_id: currentGrade.section_id },
          { where: { grade_level_id: currentGrade.id }, transaction }
        );
      }
      return currentGrade;
    });
    return res.json({ success: true, data: grade });
  } catch (err) {
    return next(err);
  }
}

async function deleteGradeLevel(req, res, next) {
  try {
    const grade = await GradeLevel.findByPk(req.params.gradeId);
    if (!grade) return next(new AppError('Grade level not found', 404, 'GRADE_NOT_FOUND'));
    assertGradeAccess(req, grade);

    await GradeLevel.sequelize.transaction(async (transaction) => {
      const slots = await TimetableSlot.findAll({
        where: { grade_level_id: grade.id },
        attributes: ['id'],
        transaction,
      });
      const slotIds = slots.map((s) => s.id);
      const sessions = await TimetableSession.findAll({
        where: { grade_level_id: grade.id },
        attributes: ['id'],
        raw: true,
        transaction,
      });
      const sessionIds = sessions.map((session) => session.id);
      await removeTimetableHistory(slotIds, transaction);
      await removeEnrollments({ grade_level_id: grade.id }, transaction);
      await Promise.all([
        TimetableSlot.destroy({ where: { grade_level_id: grade.id }, transaction }),
        TeacherSubjectAssignment.destroy({ where: { grade_level_id: grade.id }, transaction }),
        RemedialFeeStructure.destroy({ where: { grade_level_id: grade.id }, transaction }),
        ClassTeacherAssignment.destroy({ where: { grade_level_id: grade.id }, transaction }),
        AcademicChairAssignment.destroy({ where: { grade_level_id: grade.id }, transaction }),
      ]);
      if (sessionIds.length) {
        await LessonTemplate.destroy({
          where: { session_id: { [Op.in]: sessionIds } },
          transaction,
        });
      }
      await TimetableSession.destroy({ where: { grade_level_id: grade.id }, transaction });
      await Stream.destroy({ where: { grade_level_id: grade.id }, transaction });
      await grade.destroy({ transaction });
    });

    return res.json({ success: true, message: 'Class deleted' });
  } catch (err) {
    return next(err);
  }
}

async function createStream(req, res, next) {
  try {
    const { gradeLevelId, name, code, classTeacherId } = req.body;
    if (!gradeLevelId || !name || !code) {
      return next(new AppError('gradeLevelId, name, and code are required', 400, 'MISSING_FIELDS'));
    }
    const created = await Stream.sequelize.transaction(async (transaction) => {
      const academicYearId = await getRequestedAcademicYearId(req);
      const teacherId = await validateAssignee(
        classTeacherId,
        'class_teacher',
        transaction,
        null,
        academicYearId
      );
      const grade = await GradeLevel.findByPk(Number(gradeLevelId), { transaction });
      if (!grade) throw new AppError('Class not found', 404, 'GRADE_NOT_FOUND');
      assertGradeAccess(req, grade);
      const createdStream = await Stream.create(
        {
          grade_level_id: grade.id,
          name: String(name).trim(),
          code: String(code).trim().toUpperCase(),
        },
        { transaction }
      );
      if (teacherId) {
        await replaceStreamTeacher(createdStream, grade, teacherId, academicYearId, transaction);
      }
      return createdStream;
    });
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return next(err);
  }
}

async function updateStream(req, res, next) {
  try {
    const { name, code, classTeacherId } = req.body;
    const stream = await Stream.sequelize.transaction(async (transaction) => {
      const academicYearId = await getRequestedAcademicYearId(req);
      const currentStream = await Stream.findByPk(req.params.streamId, { transaction });
      if (!currentStream) throw new AppError('Stream not found', 404, 'STREAM_NOT_FOUND');
      const currentGrade = await GradeLevel.findByPk(currentStream.grade_level_id, { transaction });
      if (!currentGrade) throw new AppError('Class not found', 404, 'GRADE_NOT_FOUND');
      assertGradeAccess(req, currentGrade);
      const teacherId = Object.prototype.hasOwnProperty.call(req.body, 'classTeacherId')
        ? await validateAssignee(
            classTeacherId,
            'class_teacher',
            transaction,
            currentStream.id,
            academicYearId
          )
        : undefined;
      await currentStream.update(
        {
          ...(name ? { name: String(name).trim() } : {}),
          ...(code ? { code: String(code).trim().toUpperCase() } : {}),
        },
        { transaction }
      );
      if (teacherId !== undefined) {
        const grade = await GradeLevel.findByPk(currentStream.grade_level_id, { transaction });
        if (!grade) throw new AppError('Class not found', 404, 'GRADE_NOT_FOUND');
        await replaceStreamTeacher(currentStream, grade, teacherId, academicYearId, transaction);
      }
      return currentStream;
    });
    return res.json({ success: true, data: stream });
  } catch (err) {
    return next(err);
  }
}

async function deleteStream(req, res, next) {
  try {
    const streamId = Number(req.params.streamId);
    const stream = await Stream.findByPk(streamId, {
      include: [{ model: GradeLevel, as: 'gradeLevel' }],
    });
    if (!stream) return next(new AppError('Stream not found', 404, 'STREAM_NOT_FOUND'));
    assertGradeAccess(req, stream.gradeLevel);

    await Stream.sequelize.transaction(async (transaction) => {
      const slots = await TimetableSlot.findAll({
        where: { stream_id: streamId },
        attributes: ['id'],
        transaction,
      });
      const slotIds = slots.map((s) => s.id);
      await removeTimetableHistory(slotIds, transaction);
      await removeEnrollments({ stream_id: streamId }, transaction);
      await Promise.all([
        TimetableSlot.destroy({ where: { stream_id: streamId }, transaction }),
        TeacherSubjectAssignment.destroy({ where: { stream_id: streamId }, transaction }),
        ClassTeacherAssignment.destroy({ where: { stream_id: streamId }, transaction }),
      ]);
      await Stream.destroy({ where: { id: streamId }, transaction });
    });

    return res.json({ success: true, message: 'Stream deleted' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAssignmentOptions,
  getAcademicsReference,
  getPanelHeadOptions,
  saveSubject,
  deleteSubject,
  createGradeLevel,
  updateGradeLevel,
  deleteGradeLevel,
  createStream,
  updateStream,
  deleteStream,
};
