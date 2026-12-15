const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const {
  User,
  Role,
  UserRole,
  Section,
  ParentStudent,
  Student,
  StudentEnrollment,
  AcademicYear,
  Term,
  GradeLevel,
  Stream,
  PanelHeadAssignment,
  Subject,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} = require('../../shared/utils/jwt');
const { resolveUserAuthContext, invalidateAuthContextCache } = require('../../shared/middleware/authorize');
const { normalizePhone } = require('../../shared/utils/phone');
const { verifyLoginPassword } = require('./verifyLoginPassword');

async function loadUserWithRoles(whereClause) {
  return User.findOne({
    where: whereClause,
    include: [
      {
        model: UserRole,
        as: 'userRoles',
        include: [{ model: Role, as: 'role' }],
      },
    ],
  });
}

async function fetchLinkedBoys(parentId) {
  const links = await ParentStudent.findAll({
    where: { parent_id: parentId },
    include: [
      {
        model: Student,
        as: 'student',
        attributes: ['id', 'admission_number', 'full_name', 'gender', 'current_status', 'returned_count', 'notes'],
        include: [
          {
            model: StudentEnrollment,
            as: 'enrollments',
            include: [
              { model: AcademicYear, as: 'academicYear', attributes: ['id', 'name', 'year_number', 'is_current', 'status'] },
              { model: Term, as: 'term', attributes: ['id', 'name', 'term_number', 'is_current', 'status'] },
              { model: Section, as: 'section', attributes: ['id', 'code', 'name'] },
              { model: GradeLevel, as: 'gradeLevel', attributes: ['id', 'grade_number', 'name', 'is_exit_grade', 'exit_type'] },
              { model: Stream, as: 'stream', attributes: ['id', 'name', 'code'] },
            ],
          },
        ],
      },
    ],
  });

  return links.map((link) => ({
    relationship: link.relationship,
    ...link.student.get({ plain: true }),
  }));
}

async function buildAuthPayload(user, requestedRoleSlug = null, rememberMe = true) {
  const assignedRoles = (user.userRoles || [])
    .map((ur) => ur.role)
    .filter(Boolean)
    .sort((a, b) => b.hierarchy_rank - a.hierarchy_rank);

  if (assignedRoles.length === 0) {
    throw new AppError('No roles assigned to this user account', 403, 'NO_ROLES_ASSIGNED');
  }

  let activeRoleObj = assignedRoles[0];
  if (requestedRoleSlug) {
    const matched = assignedRoles.find((r) => r.slug === requestedRoleSlug);
    if (!matched) {
      throw new AppError(
        `Role '${requestedRoleSlug}' is not assigned to this user`,
        403,
        'ROLE_NOT_ASSIGNED'
      );
    }
    activeRoleObj = matched;
  }

  const authContext = await resolveUserAuthContext(
    {
      id: user.id,
      userType: user.user_type,
      activeRole: activeRoleObj.slug,
      activeRoleId: activeRoleObj.id,
      hierarchyRank: activeRoleObj.hierarchy_rank,
    },
    activeRoleObj
  );

  const sectionDetails =
    authContext.authScope.sectionAccessIds.length > 0
      ? await Section.findAll({
          where: { id: authContext.authScope.sectionAccessIds },
          attributes: ['id', 'code', 'name'],
        })
      : [];

  let assignmentHeading = null;
  if (activeRoleObj.slug === 'academic_chair' && authContext.authScope.gradeLevelIds.length) {
    const assignedGrades = await GradeLevel.findAll({
      where: { id: authContext.authScope.gradeLevelIds },
      attributes: ['name'],
      order: [['grade_number', 'ASC']],
    });
    assignmentHeading = assignedGrades.map((grade) => grade.name).join(', ') || null;
  } else if (activeRoleObj.slug === 'class_teacher' && authContext.authScope.streamIds.length) {
    const assignedStreams = await Stream.findAll({
      where: { id: authContext.authScope.streamIds },
      attributes: ['name'],
      include: [{ model: GradeLevel, as: 'gradeLevel', attributes: ['name'] }],
      order: [['name', 'ASC']],
    });
    assignmentHeading =
      assignedStreams
        .map((stream) => [stream.gradeLevel?.name, stream.name].filter(Boolean).join(' '))
        .join(', ') || null;
  } else if (activeRoleObj.slug === 'panel_head') {
    const panelAssignments = await PanelHeadAssignment.findAll({
      where: { user_id: user.id },
      include: [
        { model: Subject, as: 'subject', attributes: ['name'] },
        { model: Section, as: 'section', attributes: ['name'] },
      ],
    });
    const panelSubjects = [...new Set(panelAssignments.map((assignment) => assignment.subject?.name).filter(Boolean))];
    const panelSections = [...new Set(panelAssignments.map((assignment) => assignment.section?.name).filter(Boolean))];
    assignmentHeading = [...panelSubjects, ...panelSections].join(' · ') || null;
  }

  const linkedBoys = user.user_type === 'PARENT' ? await fetchLinkedBoys(user.id) : [];
  if (user.user_type === 'PARENT' && linkedBoys.length === 0) {
    throw new AppError(
      'Parent accounts must be linked to at least one child before they can sign in',
      403,
      'PARENT_WITHOUT_CHILD'
    );
  }

  const tokenPayload = {
    userId: user.id,
    userType: user.user_type,
    activeRole: activeRoleObj.slug,
    activeRoleId: activeRoleObj.id,
  };

  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = signRefreshToken(tokenPayload, rememberMe ? '30d' : '1d');

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      userType: user.user_type,
      fullName: user.full_name,
      email: user.email,
      phone: user.phone,
      staffNumber: user.staff_number,
      gender: user.gender || 'MALE',
      mustChangePassword: Boolean(user.must_change_password),
      activeRole: activeRoleObj.slug,
      activeRoleId: activeRoleObj.id,
      activeRoleName: activeRoleObj.name,
      hierarchyRank: activeRoleObj.hierarchy_rank,
      roles: assignedRoles.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        hierarchyRank: r.hierarchy_rank,
      })),
      resolvedPermissions: authContext.resolvedPermissions,
      deniedPermissions: authContext.deniedPermissions,
      allowedOverrides: authContext.allowedOverrides,
      authScope: authContext.authScope,
      sections: sectionDetails,
      assignmentHeading,
      ...(user.user_type === 'PARENT' ? { linkedBoys } : {}),
    },
  };
}

async function loginParent({ identifier, password, rememberMe = false }) {
  if (!identifier || !password) {
    throw new AppError('Phone/email and password are required', 400, 'MISSING_CREDENTIALS');
  }

  const cleanId = String(identifier).trim();
  const emailId = cleanId.toLowerCase();
  const normalizedPhone = normalizePhone(cleanId);
  const phoneCandidates = new Set([cleanId]);
  if (normalizedPhone) {
    phoneCandidates.add(normalizedPhone);
    phoneCandidates.add(`+${normalizedPhone}`);
    phoneCandidates.add(`0${normalizedPhone.slice(3)}`);
  }
  const user = await loadUserWithRoles({
    user_type: 'PARENT',
    [Op.or]: [{ email: emailId }, { phone: { [Op.in]: [...phoneCandidates] } }],
  });

  if (!user || !user.is_active) {
    throw new AppError('Invalid parent credentials', 401, 'INVALID_CREDENTIALS');
  }

  const valid = await verifyLoginPassword(user, password);
  if (!valid) {
    throw new AppError('Invalid parent credentials', 401, 'INVALID_CREDENTIALS');
  }

  // Legacy parent accounts may predate role assignment on creation; heal the
  // missing parent role so a valid phone/password login is not rejected.
  const parentRole = await Role.findOne({ where: { slug: 'parent' }, attributes: ['id'] });
  const hasParentRole = parentRole && (user.userRoles || []).some((ur) => ur.role_id === parentRole.id);
  if (parentRole && !hasParentRole) {
    await UserRole.findOrCreate({ where: { user_id: user.id, role_id: parentRole.id } });
    const healed = await loadUserWithRoles({ id: user.id });
    if (healed) return buildAuthPayload(healed, 'parent', Boolean(rememberMe));
  }

  return buildAuthPayload(user, 'parent', Boolean(rememberMe));
}

async function loginStaff({ identifier, password, rememberMe = false }) {
  if (!identifier || !password) {
    throw new AppError('Email/staff number and password are required', 400, 'MISSING_CREDENTIALS');
  }

  const cleanId = String(identifier).trim();
  const emailId = cleanId.toLowerCase();
  const user = await loadUserWithRoles({
    user_type: 'STAFF',
    [Op.or]: [{ email: emailId }, { staff_number: cleanId }],
  });

  if (!user || !user.is_active) {
    throw new AppError('Invalid staff credentials', 401, 'INVALID_CREDENTIALS');
  }

  const valid = await verifyLoginPassword(user, password);
  if (!valid) {
    throw new AppError('Invalid staff credentials', 401, 'INVALID_CREDENTIALS');
  }

  // Selects highest hierarchy_rank role automatically
  return buildAuthPayload(user, null, Boolean(rememberMe));
}

async function switchRole(userId, targetRoleSlug) {
  if (!targetRoleSlug) {
    throw new AppError('Target role slug is required', 400, 'MISSING_ROLE');
  }

  const user = await loadUserWithRoles({ id: userId, is_active: true });
  if (!user) {
    throw new AppError('User not found or inactive', 404, 'USER_NOT_FOUND');
  }

  invalidateAuthContextCache(userId);
  return buildAuthPayload(user, targetRoleSlug);
}

async function refreshSession(refreshToken) {
  if (!refreshToken) {
    throw new AppError('Refresh token is missing', 401, 'MISSING_REFRESH_TOKEN');
  }

  const decoded = verifyRefreshToken(refreshToken);
  const user = await loadUserWithRoles({ id: decoded.userId, is_active: true });
  if (!user) {
    throw new AppError('User not found or inactive', 401, 'USER_NOT_FOUND');
  }

  return buildAuthPayload(user, decoded.activeRole || null);
}

async function getMe(userId, activeRoleSlug) {
  const user = await loadUserWithRoles({ id: userId, is_active: true });
  if (!user) {
    throw new AppError('User not found or inactive', 404, 'USER_NOT_FOUND');
  }

  const payload = await buildAuthPayload(user, activeRoleSlug);
  return payload.user;
}

async function updateProfile(userId, activeRoleSlug, { fullName, email, phone, gender }) {
  const cleanFullName = fullName ? String(fullName).trim() : '';
  const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
  const normalizedPhone = normalizePhone(phone);
  const user = await User.findByPk(userId);

  if (!user || !user.is_active) {
    throw new AppError('User not found or inactive', 404, 'USER_NOT_FOUND');
  }
  if (!cleanFullName || !normalizedPhone || (user.user_type === 'STAFF' && !normalizedEmail)) {
    throw new AppError(
      'Full name, a valid phone number, and staff email are required',
      400,
      'INVALID_PROFILE'
    );
  }

  await user.update({
    full_name: cleanFullName,
    email: normalizedEmail,
    phone: normalizedPhone,
    ...(gender ? { gender: String(gender).toUpperCase() === 'FEMALE' ? 'FEMALE' : 'MALE' } : {}),
  });

  const reloaded = await loadUserWithRoles({ id: userId, is_active: true });
  return buildAuthPayload(reloaded, activeRoleSlug, true);
}

async function changePassword(userId, newPassword, currentPassword) {
  if (!newPassword || String(newPassword).length < 8) {
    throw new AppError(
      'New password must be at least 8 characters long',
      400,
      'WEAK_PASSWORD'
    );
  }

  const user = await User.findByPk(userId);
  if (!user || !user.is_active) {
    throw new AppError('User not found or inactive', 404, 'USER_NOT_FOUND');
  }
  if (!user.must_change_password) {
    if (!currentPassword) {
      throw new AppError('Current password is required', 400, 'CURRENT_PASSWORD_REQUIRED');
    }
    const validCurrentPassword = await bcrypt.compare(String(currentPassword), user.password_hash);
    if (!validCurrentPassword) {
      throw new AppError('Current password is incorrect', 400, 'INVALID_CURRENT_PASSWORD');
    }
  }

  const passwordHash = await bcrypt.hash(String(newPassword), 10);
  await user.update({
    password_hash: passwordHash,
    must_change_password: false,
  });

  const reloaded = await loadUserWithRoles({ id: userId, is_active: true });
  return buildAuthPayload(reloaded, null, true);
}

module.exports = {
  loginParent,
  loginStaff,
  switchRole,
  refreshSession,
  getMe,
  updateProfile,
  changePassword,
};
