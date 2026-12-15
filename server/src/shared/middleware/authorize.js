const { Op } = require('sequelize');
const { AppError } = require('./errorHandler');
const {
  Permission,
  RolePermission,
  UserPermissionOverride,
  UserSection,
  AcademicYear,
  AcademicChairAssignment,
  PanelHeadAssignment,
  TeacherSubjectAssignment,
  ClassTeacherAssignment,
  TimetableSlot,
  ParentStudent,
  Section,
  GradeLevel,
  Subject,
  Stream,
} = require('../../database/models');

const adminManagedPermissions = new Set([
  'calendar.manage',
  'users.manage',
  'learners.manage',
  'academics.manage',
]);

// Permission definitions are static seed data (no endpoints mutate them),
// so they are loaded once and reused for the process lifetime.
let allPermissionsPromise = null;
function loadAllPermissions() {
  if (!allPermissionsPromise) {
    allPermissionsPromise = Permission.findAll({
      attributes: ['id', 'code', 'module', 'description'],
    }).catch((error) => {
      allPermissionsPromise = null;
      throw error;
    });
  }
  return allPermissionsPromise;
}

// Auth context resolution runs ~12 queries; it previously ran on EVERY
// API request. Cache per user/role/year/term/section for 30s and return a
// clone so per-request mutations (selectedSectionId etc.) never leak.
const AUTH_CONTEXT_CACHE_TTL_MS = 30000;
const authContextCache = new Map();

function invalidateAuthContextCache(userId = null) {
  if (userId == null) {
    authContextCache.clear();
    return;
  }
  const prefix = `${userId}|`;
  for (const key of authContextCache.keys()) {
    if (key.startsWith(prefix)) {
      authContextCache.delete(key);
    }
  }
}

async function resolveUserAuthContext(
  user,
  activeRoleObj,
  requestedAcademicYearId = null,
  requestedSectionId = null,
  requestedTermId = null
) {
  const cacheKey = [
    user?.id || '',
    activeRoleObj?.slug || user?.activeRole || '',
    requestedAcademicYearId || '',
    requestedTermId || '',
    requestedSectionId || '',
  ].join('|');
  const cached = authContextCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return structuredClone(cached.value);
  }
  const value = await resolveUserAuthContextUncached(
    user,
    activeRoleObj,
    requestedAcademicYearId,
    requestedSectionId,
    requestedTermId
  );
  if (authContextCache.size > 2000) authContextCache.clear();
  authContextCache.set(cacheKey, { value, expiresAt: Date.now() + AUTH_CONTEXT_CACHE_TTL_MS });
  return structuredClone(value);
}

async function resolveUserAuthContextUncached(
  user,
  activeRoleObj,
  requestedAcademicYearId = null,
  requestedSectionId = null,
  requestedTermId = null
) {
  const isSuperAdmin =
    (activeRoleObj && activeRoleObj.slug === 'superadmin') ||
    (user && user.activeRole === 'superadmin');

  const allPermissions = await loadAllPermissions();

  if (isSuperAdmin) {
    const [sections, grades, subjects, streams] = await Promise.all([
      Section.findAll({ attributes: ['id'] }),
      GradeLevel.findAll({ attributes: ['id'] }),
      Subject.findAll({ attributes: ['id'] }),
      Stream.findAll({ attributes: ['id'] }),
    ]);

    return {
      isSuperAdmin: true,
      resolvedPermissions: allPermissions.map((p) => p.code),
      deniedPermissions: [],
      allowedOverrides: [],
      authScope: {
        isUnrestricted: true,
        sectionIds: sections.map((s) => s.id),
        sectionAccessIds: sections.map((s) => s.id),
        gradeLevelIds: grades.map((g) => g.id),
        subjectIds: subjects.map((sub) => sub.id),
        streamIds: streams.map((st) => st.id),
        teacherId: user.id,
        academicYearId: Number(requestedAcademicYearId) || null,
        termId: Number(requestedTermId) || null,
        studentIds: null,
      },
    };
  }

  const activeRoleId = activeRoleObj ? activeRoleObj.id : user.activeRoleId;
  const activeSlug = activeRoleObj ? activeRoleObj.slug : user.activeRole;
  const userId = user.id;
  const rawYearId = requestedAcademicYearId || null;
  let academicYearId = null;
  if (rawYearId !== null && rawYearId !== undefined && rawYearId !== '') {
    academicYearId = Number(rawYearId);
    if (!Number.isInteger(academicYearId) || academicYearId < 1) {
      throw new AppError('Invalid academic year scope', 400, 'INVALID_ACADEMIC_YEAR');
    }
    const academicYear = await AcademicYear.findByPk(academicYearId, { attributes: ['id'] });
    if (!academicYear) {
      throw new AppError('Requested academic year not found', 404, 'ACADEMIC_YEAR_NOT_FOUND');
    }
  } else {
    const currentYear = await AcademicYear.findOne({
      where: { is_current: true },
      attributes: ['id'],
    });
    academicYearId = currentYear?.id || null;
  }
  const termId = Number(requestedTermId) || null;

  const [rolePerms, overrides, userSections, chairAssignments, panelAssignments, classAssignments, teacherSlots, teacherSubjectAssignments, parentLinks] =
    await Promise.all([
      activeRoleId
        ? RolePermission.findAll({
            where: { role_id: activeRoleId },
            include: [{ model: Permission, as: 'permission', attributes: ['code'] }],
          })
        : [],
      UserPermissionOverride.findAll({
        where: { user_id: userId },
        include: [{ model: Permission, as: 'permission', attributes: ['code'] }],
      }),
      UserSection.findAll({ where: { user_id: userId }, attributes: ['section_id'] }),
      AcademicChairAssignment.findAll({
        where: { user_id: userId },
        attributes: ['grade_level_id', 'section_id'],
      }),
      PanelHeadAssignment.findAll({
        where: {
          user_id: userId,
          [Op.or]: [
            { academic_year_id: academicYearId },
            { academic_year_id: null },
          ],
        },
        attributes: ['subject_id', 'section_id', 'academic_year_id'],
      }),
      ClassTeacherAssignment.findAll({
        where: { user_id: userId },
        attributes: ['stream_id', 'grade_level_id', 'section_id', 'academic_year_id'],
      }),
      TimetableSlot.findAll({
        where: { teacher_id: userId, academic_year_id: academicYearId || -1 },
        attributes: ['section_id', 'grade_level_id', 'subject_id', 'stream_id'],
      }),
      TeacherSubjectAssignment.findAll({
        where: {
          teacher_id: userId,
          academic_year_id: academicYearId || -1,
          term_id: termId || -1,
        },
        attributes: ['subject_id', 'section_id', 'stream_id'],
        include: [{ model: Stream, as: 'stream', attributes: ['id', 'grade_level_id'] }],
      }),
      user.userType === 'PARENT' || user.user_type === 'PARENT'
        ? ParentStudent.findAll({ where: { parent_id: userId }, attributes: ['student_id'] })
        : [],
    ]);

  const rolePermSet = new Set(rolePerms.map((rp) => rp.permission?.code).filter(Boolean));
  const allowSet = new Set();
  const denySet = new Set();

  for (const ov of overrides) {
    const code = ov.permission?.code;
    if (!code) continue;
    if (ov.effect === 'DENY') {
      denySet.add(code);
    } else if (ov.effect === 'ALLOW') {
      allowSet.add(code);
    }
  }

  const resolvedSet = new Set([...rolePermSet, ...allowSet]);
  for (const denied of denySet) {
    resolvedSet.delete(denied);
  }
  if (activeSlug === 'panel_head') {
    const panelHeadViewPermissions = new Set([
      'timetable.view',
      'teachers.view',
      'teacher_subjects.view',
    ]);
    for (const permission of [...resolvedSet]) {
      if (!panelHeadViewPermissions.has(permission)) {
        resolvedSet.delete(permission);
        denySet.add(permission);
      }
    }
  }
  if (activeSlug === 'remedial_clerk') {
    for (const permission of ['learners.view', 'learners.manage', 'teachers.view']) {
      if (!denySet.has(permission)) resolvedSet.add(permission);
    }
    for (const permission of [
      'timetable.view',
      'lessons.manage',
      'lessons.status.manage',
      'teacher_subjects.view',
      'teacher_subjects.manage',
      'attendance.mark',
      'attendance.view',
    ]) {
      resolvedSet.delete(permission);
      denySet.add(permission);
    }
  }
  if (activeSlug === 'academic_chair') {
    // Chairs view lessons/timetables but do not manage them. They may still
    // record a lesson status when the class teacher has not (enforced in
    // recordLessonStatus).
    for (const permission of ['lessons.manage', 'timetable.manage', 'attendance.mark']) {
      resolvedSet.delete(permission);
      denySet.add(permission);
    }
    if (!denySet.has('lessons.status.manage')) resolvedSet.add('lessons.status.manage');
    // Chairs may view remedial payments/claims in their scope but cannot collect.
    denySet.delete('fees.view');
    resolvedSet.add('fees.view');
  }
  if (activeSlug === 'academic_chair' || activeSlug === 'class_teacher') {
    if (!denySet.has('fees.view')) resolvedSet.add('fees.view');
  }

  const userSectionIdSet = new Set(userSections.map((us) => us.section_id));
  const sectionIdSet = new Set(userSectionIdSet);
  const sectionAccessIdSet = new Set(userSectionIdSet);
  const gradeLevelIdSet = new Set();
  const subjectIdSet = new Set();
  const streamIdSet = new Set();

  for (const ca of chairAssignments) {
    if (ca.grade_level_id) gradeLevelIdSet.add(ca.grade_level_id);
    if (ca.section_id) {
      sectionIdSet.add(ca.section_id);
      sectionAccessIdSet.add(ca.section_id);
    }
  }
  for (const pa of panelAssignments) {
    if (pa.subject_id) subjectIdSet.add(pa.subject_id);
    if (pa.section_id) {
      sectionIdSet.add(pa.section_id);
      sectionAccessIdSet.add(pa.section_id);
    }
  }
  for (const assignment of teacherSubjectAssignments) {
    if (assignment.subject_id) subjectIdSet.add(assignment.subject_id);
    if (assignment.section_id) {
      sectionIdSet.add(assignment.section_id);
      sectionAccessIdSet.add(assignment.section_id);
    }
    if (assignment.grade_level_id) {
      gradeLevelIdSet.add(assignment.grade_level_id);
    }
    if (assignment.stream_id) {
      streamIdSet.add(assignment.stream_id);
      if (assignment.stream?.grade_level_id) {
        gradeLevelIdSet.add(assignment.stream.grade_level_id);
      }
    }
  }
  for (const cta of classAssignments) {
    if (cta.section_id) sectionAccessIdSet.add(cta.section_id);
  }
  const activeClassAssignments = classAssignments.filter(
    (assignment) =>
      assignment.academic_year_id === academicYearId ||
      assignment.academic_year_id === null
  );
  for (const assignment of activeClassAssignments) {
    if (assignment.stream_id) streamIdSet.add(assignment.stream_id);
    if (assignment.grade_level_id) gradeLevelIdSet.add(assignment.grade_level_id);
    if (assignment.section_id) sectionIdSet.add(assignment.section_id);
  }
  for (const slot of teacherSlots) {
    if (slot.section_id) {
      sectionIdSet.add(slot.section_id);
      sectionAccessIdSet.add(slot.section_id);
    }
    if (slot.grade_level_id) gradeLevelIdSet.add(slot.grade_level_id);
    if (slot.subject_id) subjectIdSet.add(slot.subject_id);
    if (slot.stream_id) streamIdSet.add(slot.stream_id);
  }

  let panelHeadScopes = [];
  if (activeSlug === 'panel_head') {
    panelHeadScopes = panelAssignments
      .map((assignment) => ({
        sectionId: Number(assignment.section_id),
        subjectId: Number(assignment.subject_id),
      }))
      .filter(({ sectionId, subjectId }) => sectionId > 0 && subjectId > 0);

    sectionIdSet.clear();
    sectionAccessIdSet.clear();
    gradeLevelIdSet.clear();
    subjectIdSet.clear();
    streamIdSet.clear();
    for (const { sectionId, subjectId } of panelHeadScopes) {
      sectionIdSet.add(sectionId);
      sectionAccessIdSet.add(sectionId);
      subjectIdSet.add(subjectId);
    }

    if (panelHeadScopes.length) {
      const panelPairWhere = {
        [Op.or]: panelHeadScopes.map(({ sectionId, subjectId }) => ({
          section_id: sectionId,
          subject_id: subjectId,
        })),
      };
      const [subjectAssignments, subjectSlots] = await Promise.all([
        TeacherSubjectAssignment.findAll({
          where: {
            academic_year_id: academicYearId || -1,
            term_id: termId || -1,
            ...panelPairWhere,
          },
          attributes: ['grade_level_id', 'stream_id'],
        }),
        TimetableSlot.findAll({
          where: {
            academic_year_id: academicYearId || -1,
            term_id: termId || -1,
            ...panelPairWhere,
          },
          attributes: ['grade_level_id', 'stream_id'],
        }),
      ]);
      const classWideGradeIds = new Set();
      for (const assignment of subjectAssignments) {
        if (assignment.grade_level_id) gradeLevelIdSet.add(assignment.grade_level_id);
        if (assignment.stream_id) streamIdSet.add(assignment.stream_id);
        else if (assignment.grade_level_id) classWideGradeIds.add(assignment.grade_level_id);
      }
      for (const slot of subjectSlots) {
        if (slot.grade_level_id) gradeLevelIdSet.add(slot.grade_level_id);
        if (slot.stream_id) streamIdSet.add(slot.stream_id);
      }
      if (classWideGradeIds.size) {
        const classStreams = await Stream.findAll({
          where: { grade_level_id: { [Op.in]: [...classWideGradeIds] } },
          attributes: ['id'],
        });
        classStreams.forEach((stream) => streamIdSet.add(stream.id));
      }
    }

    if (!sectionIdSet.size) sectionIdSet.add(-1);
    if (!gradeLevelIdSet.size) gradeLevelIdSet.add(-1);
    if (!subjectIdSet.size) subjectIdSet.add(-1);
    if (!streamIdSet.size) streamIdSet.add(-1);
  } else if (activeSlug === 'academic_chair') {
    sectionIdSet.clear();
    sectionAccessIdSet.clear();
    gradeLevelIdSet.clear();
    for (const ca of chairAssignments) {
      if (ca.grade_level_id) gradeLevelIdSet.add(ca.grade_level_id);
      if (ca.section_id) {
        sectionIdSet.add(ca.section_id);
        sectionAccessIdSet.add(ca.section_id);
      }
    }
  } else if (activeSlug === 'class_teacher') {
    sectionIdSet.clear();
    sectionAccessIdSet.clear();
    gradeLevelIdSet.clear();
    streamIdSet.clear();
    for (const assignment of activeClassAssignments) {
      if (assignment.stream_id) streamIdSet.add(assignment.stream_id);
      if (assignment.grade_level_id) gradeLevelIdSet.add(assignment.grade_level_id);
      if (assignment.section_id) {
        sectionIdSet.add(assignment.section_id);
        sectionAccessIdSet.add(assignment.section_id);
      }
    }
  } else if (activeSlug === 'teacher') {
    sectionIdSet.clear();
    sectionAccessIdSet.clear();
    for (const assignment of teacherSubjectAssignments) {
      if (assignment.section_id) {
        sectionIdSet.add(assignment.section_id);
        sectionAccessIdSet.add(assignment.section_id);
      }
    }
    for (const slot of teacherSlots) {
      if (slot.section_id) {
        sectionIdSet.add(slot.section_id);
        sectionAccessIdSet.add(slot.section_id);
      }
    }
  }

  const isSectionWideRole = ['admin', 'remedial_clerk'].includes(activeSlug);

  let adminCoversAllSections = false;
  if (isSectionWideRole) {
    sectionIdSet.clear();
    if (activeSlug === 'admin') {
      const schoolSections = await Section.findAll({ attributes: ['id'] });
      const allSectionIds = schoolSections.map((section) => Number(section.id));
      if (userSectionIdSet.size === 0) {
        // No section assignments: the admin gets no section access.
        // (Previously this silently granted every section.)
      } else {
        userSectionIdSet.forEach((sectionId) => sectionIdSet.add(sectionId));
      }
      adminCoversAllSections = allSectionIds.length > 0
        && allSectionIds.every((sectionId) => sectionIdSet.has(sectionId));
    } else {
      userSectionIdSet.forEach((sectionId) => sectionIdSet.add(sectionId));
    }
    sectionIdSet.forEach((sectionId) => sectionAccessIdSet.add(sectionId));
    gradeLevelIdSet.clear();
    subjectIdSet.clear();
    streamIdSet.clear();
  }

  if (isSectionWideRole && sectionIdSet.size > 0) {
    const [secGrades, secStreams, allSubjects] = await Promise.all([
      GradeLevel.findAll({ where: { section_id: [...sectionIdSet] }, attributes: ['id'] }),
      Stream.findAll({
        include: [
          {
            model: GradeLevel,
            as: 'gradeLevel',
            where: { section_id: [...sectionIdSet] },
            attributes: [],
          },
        ],
        attributes: ['id'],
      }),
      Subject.findAll({
        where: {
          [Op.or]: [
            { section_id: { [Op.in]: [...sectionIdSet] } },
            { section_id: null },
          ],
        },
        attributes: ['id'],
      }),
    ]);
    secGrades.forEach((g) => gradeLevelIdSet.add(g.id));
    secStreams.forEach((s) => streamIdSet.add(s.id));
    allSubjects.forEach((sub) => subjectIdSet.add(sub.id));
  }

  if (activeSlug === 'academic_chair') {
    sectionIdSet.clear();
    gradeLevelIdSet.clear();
    subjectIdSet.clear();
    streamIdSet.clear();
    chairAssignments.forEach((assignment) => {
      if (assignment.section_id) sectionIdSet.add(assignment.section_id);
      if (assignment.grade_level_id) gradeLevelIdSet.add(assignment.grade_level_id);
    });
    if (!gradeLevelIdSet.size) {
      sectionIdSet.add(-1);
      gradeLevelIdSet.add(-1);
    }
  } else if (activeSlug === 'class_teacher') {
    sectionIdSet.clear();
    gradeLevelIdSet.clear();
    subjectIdSet.clear();
    streamIdSet.clear();
    activeClassAssignments.forEach((assignment) => {
      if (assignment.section_id) sectionIdSet.add(assignment.section_id);
      if (assignment.grade_level_id) gradeLevelIdSet.add(assignment.grade_level_id);
      if (assignment.stream_id) streamIdSet.add(assignment.stream_id);
    });
    if (!streamIdSet.size) {
      sectionIdSet.add(-1);
      gradeLevelIdSet.add(-1);
      streamIdSet.add(-1);
    }
  }

  const roleSectionAccessIdSet = isSectionWideRole
    ? activeSlug === 'admin'
      ? new Set(sectionIdSet)
      : new Set(userSectionIdSet)
    : ['academic_chair', 'class_teacher'].includes(activeSlug)
      ? new Set([...sectionIdSet].filter((sectionId) => sectionId > 0))
      : sectionAccessIdSet;
  let selectedSectionId = requestedSectionId ? Number(requestedSectionId) : null;
  if (
    selectedSectionId !== null &&
    (!Number.isInteger(selectedSectionId) || selectedSectionId < 1)
  ) {
    throw new AppError('Invalid section scope', 400, 'INVALID_SECTION');
  }
  if (selectedSectionId && !roleSectionAccessIdSet.has(selectedSectionId)) {
    // Stale section header (e.g. left over from a previous role/assignment):
    // ignore it and scope to assigned sections instead of failing every
    // request with 403. Access is never widened beyond assigned sections.
    selectedSectionId = null;
  }
  if (selectedSectionId) {
    sectionIdSet.clear();
    sectionIdSet.add(selectedSectionId);
  }
  if (activeSlug === 'panel_head' && selectedSectionId) {
    panelHeadScopes = panelHeadScopes.filter(
      (scope) => scope.sectionId === selectedSectionId
    );
  }

  if (isSectionWideRole && !sectionIdSet.size) {
    sectionIdSet.add(-1);
  } else if (
    activeSlug !== 'parent' &&
    !sectionIdSet.size &&
    !gradeLevelIdSet.size &&
    !streamIdSet.size &&
    !subjectIdSet.size
  ) {
    sectionIdSet.add(-1);
  }

  return {
    isSuperAdmin: false,
    resolvedPermissions: [...resolvedSet],
    deniedPermissions: [...denySet],
    allowedOverrides: [...allowSet],
    authScope: {
      isUnrestricted: adminCoversAllSections,
      sectionIds: [...sectionIdSet],
      sectionAccessIds: [...roleSectionAccessIdSet],
      gradeLevelIds: [...gradeLevelIdSet],
      subjectIds: [...subjectIdSet],
      panelHeadScopes,
      streamIds: [...streamIdSet],
      teacherId: user.userType === 'STAFF' || user.user_type === 'STAFF' ? userId : null,
      academicYearId,
      termId,
      studentIds:
        user.userType === 'PARENT' || user.user_type === 'PARENT'
          ? parentLinks.map((pl) => pl.student_id)
          : null,
    },
  };
}

function authorize(requiredPermissions = null) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new AppError('Please sign in to continue.', 401, 'UNAUTHENTICATED'));
      }

      const context = await resolveUserAuthContext(
        req.user,
        {
          id: req.user.activeRoleId,
          slug: req.user.activeRole,
          hierarchy_rank: req.user.hierarchyRank,
        },
        req.temporalContext?.academicYearId ||
          req.headers['x-academic-year-id'] ||
          req.query.academicYearId,
        req.headers['x-section-id'] || req.query.sectionId,
        req.temporalContext?.termId ||
          req.headers['x-term-id'] ||
          req.query.termId
      );

      req.resolvedPermissions = context.resolvedPermissions;
      req.deniedPermissions = context.deniedPermissions;
      req.authScope = context.authScope;
      if (req.authScope && !req.authScope.academicYearId) {
        req.authScope.academicYearId =
          req.temporalContext?.academicYearId ||
          Number(req.headers['x-academic-year-id'] || req.query.academicYearId) ||
          null;
      }
      const requestedSectionId = req.headers['x-section-id'] || req.query.sectionId;
      if (req.authScope && requestedSectionId) {
        const selectedSectionId = Number(requestedSectionId);
        if (!Number.isInteger(selectedSectionId) || selectedSectionId < 1) {
          throw new AppError('Invalid section scope', 400, 'INVALID_SECTION');
        }
        if (
          req.authScope.isUnrestricted &&
          !(await Section.findByPk(selectedSectionId, { attributes: ['id'] }))
        ) {
          // Stale section header - ignore instead of blocking the request.
        } else {
          req.authScope.selectedSectionId = selectedSectionId;
        }
      }

      if (context.isSuperAdmin) {
        return next();
      }

      if (requiredPermissions) {
        const requiredList = Array.isArray(requiredPermissions)
          ? requiredPermissions
          : [requiredPermissions];

        for (const perm of requiredList) {
          if (context.deniedPermissions.includes(perm)) {
            return next(
              new AppError('You do not have permission to perform this action.', 403, 'PERMISSION_DENIED')
            );
          }
          const isAdminManagedPermission =
            req.user.activeRole === 'admin' && adminManagedPermissions.has(perm);
          if (!context.resolvedPermissions.includes(perm) && !isAdminManagedPermission) {
            return next(
              new AppError('You do not have permission to perform this action.', 403, 'FORBIDDEN')
            );
          }
        }
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  authorize,
  resolveUserAuthContext,
  invalidateAuthContextCache,
};
