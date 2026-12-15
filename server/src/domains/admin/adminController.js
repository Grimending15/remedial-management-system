const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const {
  sequelize,
  User,
  Role,
  Permission,
  RolePermission,
  UserRole,
  UserPermissionOverride,
  UserSection,
  Section,
  Student,
  ParentStudent,
  AcademicChairAssignment,
  PanelHeadAssignment,
  ClassTeacherAssignment,
  TimetableSlot,
  LessonAttendance,
  LessonStatusRecord,
  RemedialPayment,
} = require('../../database/models');
const { AppError } = require('../../shared/middleware/errorHandler');
const { invalidateAuthContextCache } = require('../../shared/middleware/authorize');
const { normalizePhone } = require('../../shared/utils/phone');
const {
  createParentWithStudents,
  getScopedStudentIds,
} = require('../learners/parentService');

function getParentManagementScope(req) {
  if (req.user?.activeRole === 'superadmin' && !req.authScope?.selectedSectionId) return null;
  if (!req.authScope) {
    return { isUnrestricted: false, sectionIds: [-1], streamIds: [], gradeLevelIds: [] };
  }
  return {
    ...req.authScope,
    selectedSectionId: req.authScope.selectedSectionId || null,
  };
}

async function getSuperAdminUserIds(transaction) {
  const superAdminRole = await Role.findOne({
    where: { slug: 'superadmin' },
    ...(transaction ? { transaction } : {}),
  });
  if (!superAdminRole) return [];
  const links = await UserRole.findAll({
    where: { role_id: superAdminRole.id },
    attributes: ['user_id'],
    ...(transaction ? { transaction } : {}),
  });
  return links.map((link) => Number(link.user_id));
}

async function assertCanManageTargetUser(req, userId, transaction) {
  if (req.user.activeRole === 'superadmin') return;
  const superAdminIds = await getSuperAdminUserIds(transaction);
  if (superAdminIds.includes(Number(userId))) {
    throw new AppError('Only a Superadmin can manage a Superadmin account', 403, 'FORBIDDEN');
  }
  const visibleIds = await getVisibleStaffIds(req, transaction);
  if (visibleIds && !visibleIds.includes(Number(userId))) {
    throw new AppError('You can only manage staff in your assigned sections', 403, 'USER_OUT_OF_SCOPE');
  }
  const selectedSectionId = req.authScope?.selectedSectionId;
  if (selectedSectionId && Number(userId) !== Number(req.user.id)) {
    const inSelectedSection = await UserSection.findOne({
      where: { user_id: Number(userId), section_id: Number(selectedSectionId) },
      attributes: ['user_id'],
      ...(transaction ? { transaction } : {}),
    });
    if (!inSelectedSection) {
      throw new AppError('You can only manage staff in the selected section', 403, 'USER_OUT_OF_SCOPE');
    }
  }
}

async function getVisibleStaffIds(req, transaction = null) {
  if (req.user.activeRole === 'admin') return null;
  if (!req.authScope) return null;
  if (req.authScope.isUnrestricted && !req.authScope.selectedSectionId) return null;
  const sectionIds = req.authScope.selectedSectionId
    ? [Number(req.authScope.selectedSectionId)]
    : (req.authScope.sectionIds || []).map(Number).filter((id) => id > 0);
  if (!sectionIds.length) return [Number(req.user.id)];

  const [userSections, chairs, panels, classTeachers, timetableTeachers] = await Promise.all([
    UserSection.findAll({
      where: { section_id: { [Op.in]: sectionIds } },
      attributes: ['user_id'],
      ...(transaction ? { transaction } : {}),
    }),
    AcademicChairAssignment.findAll({
      where: { section_id: { [Op.in]: sectionIds } },
      attributes: ['user_id'],
      ...(transaction ? { transaction } : {}),
    }),
    PanelHeadAssignment.findAll({
      where: { section_id: { [Op.in]: sectionIds } },
      attributes: ['user_id'],
      ...(transaction ? { transaction } : {}),
    }),
    ClassTeacherAssignment.findAll({
      where: { section_id: { [Op.in]: sectionIds } },
      attributes: ['user_id'],
      ...(transaction ? { transaction } : {}),
    }),
    TimetableSlot.findAll({
      where: { section_id: { [Op.in]: sectionIds } },
      attributes: ['teacher_id'],
      ...(transaction ? { transaction } : {}),
    }),
  ]);
  return [...new Set([
    Number(req.user.id),
    ...userSections.map((row) => Number(row.user_id)),
    ...chairs.map((row) => Number(row.user_id)),
    ...panels.map((row) => Number(row.user_id)),
    ...classTeachers.map((row) => Number(row.user_id)),
    ...timetableTeachers.map((row) => Number(row.teacher_id)).filter((id) => id > 0),
  ])];
}

async function listUsers(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const offset = (page - 1) * limit;
    const userType = req.query.userType;
    const search = req.query.search ? String(req.query.search).trim() : '';

    const where = {};
    if (userType === 'STAFF' || userType === 'PARENT') {
      where.user_type = userType;
    }
    if (search) {
      where[Op.or] = [
        { full_name: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
        { phone: { [Op.like]: `%${search}%` } },
        { staff_number: { [Op.like]: `%${search}%` } },
      ];
    }
    if (req.user.activeRole === 'admin') {
      const hiddenIds = await getSuperAdminUserIds();
      if (hiddenIds.length) where.id = { [Op.notIn]: hiddenIds };
    }
    const visibleIds = await getVisibleStaffIds(req);
    if (visibleIds) {
      where.id = {
        ...(where.id || {}),
        [Op.in]: visibleIds,
      };
    }
    const selectedSectionId = req.authScope?.selectedSectionId;
    if (selectedSectionId) {
      const sectionUsers = await UserSection.findAll({
        where: { section_id: Number(selectedSectionId) },
        attributes: ['user_id'],
      });
      const sectionUserIds = [...new Set([
        ...sectionUsers.map((row) => Number(row.user_id)),
        Number(req.user.id),
      ])];
      where.id = {
        ...(where.id || {}),
        [Op.in]: sectionUserIds,
      };
    }

    const { count, rows } = await User.findAndCountAll({
      where,
      distinct: true,
      limit,
      offset,
      attributes: [
        'id',
        'user_type',
        'full_name',
        'email',
        'phone',
        'staff_number',
        'gender',
        'must_change_password',
        'is_active',
        'created_at',
      ],
      include: [
        {
          model: UserRole,
          as: 'userRoles',
          include: [{ model: Role, as: 'role', attributes: ['id', 'slug', 'name', 'hierarchy_rank'] }],
        },
        {
          model: UserSection,
          as: 'userSections',
          include: [{ model: Section, as: 'section', attributes: ['id', 'code', 'name'] }],
        },
        {
          model: UserPermissionOverride,
          as: 'permissionOverrides',
          include: [{ model: Permission, as: 'permission', attributes: ['id', 'code', 'module'] }],
        },
      ],
      order: [['id', 'ASC']],
    });

    return res.json({
      success: true,
      data: {
        users: rows,
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.max(1, Math.ceil(count / limit)),
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getUser(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId < 1) {
      throw new AppError('Invalid user ID', 400, 'INVALID_USER_ID');
    }

    await assertCanManageTargetUser(req, userId);
    const user = await User.findOne({
      where: { id: userId, user_type: 'STAFF' },
      attributes: [
        'id',
        'user_type',
        'full_name',
        'email',
        'phone',
        'staff_number',
        'gender',
        'must_change_password',
        'is_active',
        'created_at',
      ],
      include: [
        {
          model: UserRole,
          as: 'userRoles',
          include: [{ model: Role, as: 'role', attributes: ['id', 'slug', 'name', 'hierarchy_rank'] }],
        },
        {
          model: UserSection,
          as: 'userSections',
          include: [{ model: Section, as: 'section', attributes: ['id', 'code', 'name'] }],
        },
        {
          model: UserPermissionOverride,
          as: 'permissionOverrides',
          include: [{ model: Permission, as: 'permission', attributes: ['id', 'code', 'module'] }],
        },
      ],
    });
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    return res.json({ success: true, data: { user } });
  } catch (err) {
    return next(err);
  }
}

async function createUser(req, res, next) {
  try {
    const {
      userType = 'STAFF',
      fullName,
      email,
      phone,
      staffNumber,
      gender,
      roleIds = [],
      sectionIds = [],
    } = req.body;

    const normalizedPhone = normalizePhone(phone);
    const normalizedEmail = email ? String(email).trim().toLowerCase() : null;

    if (userType !== 'STAFF') {
      throw new AppError('Parent accounts must be created with linked students', 400, 'PARENT_LINK_REQUIRED');
    }
    if (!fullName || !normalizedPhone || !normalizedEmail) {
      throw new AppError(
        'Full name, email, and a valid phone number are required (phone is used as the default first-time password)',
        400,
        'MISSING_FIELDS'
      );
    }
    if (userType === 'STAFF' && (!Array.isArray(roleIds) || roleIds.length === 0)) {
      throw new AppError('At least one role is required for staff accounts', 400, 'MISSING_ROLE');
    }
    const normalizedGender = gender === 'FEMALE' ? 'FEMALE' : 'MALE';
    if (gender !== undefined && gender !== null && gender !== '' && !['MALE', 'FEMALE'].includes(String(gender).toUpperCase())) {
      throw new AppError('Select a valid gender', 400, 'INVALID_GENDER');
    }
    if (!Array.isArray(sectionIds)) {
      throw new AppError('Assign the staff member to valid sections', 400, 'INVALID_SECTION');
    }
    const normalizedSectionIds = [...new Set(sectionIds.map(Number))];
    if (normalizedSectionIds.some((sectionId) => !Number.isInteger(sectionId) || sectionId < 1)) {
      throw new AppError('Assign the staff member to valid sections', 400, 'INVALID_SECTION');
    }
    if (!normalizedSectionIds.length) {
      throw new AppError('Assign the staff member to at least one section', 400, 'SECTION_REQUIRED');
    }

    const manageableSectionIds = req.authScope?.isUnrestricted
      ? (await Section.findAll({ attributes: ['id'] })).map((section) => Number(section.id))
      : (req.authScope?.sectionIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0);
    const manageableSectionIdSet = new Set(manageableSectionIds);
    if (normalizedSectionIds.some((sectionId) => !manageableSectionIdSet.has(sectionId))) {
      throw new AppError('Assign the staff member only to sections within your access', 403, 'SECTION_OUT_OF_SCOPE');
    }
    const validSectionCount = await Section.count({
      where: { id: { [Op.in]: normalizedSectionIds } },
    });
    if (validSectionCount !== normalizedSectionIds.length) {
      throw new AppError('One or more selected sections do not exist', 400, 'INVALID_SECTION');
    }

    const normalizedRoleIds = [...new Set((roleIds || []).map(Number))];
    if (normalizedRoleIds.some((roleId) => !Number.isInteger(roleId) || roleId < 1)) {
      throw new AppError('Assign the staff member to valid roles', 400, 'INVALID_ROLE');
    }
    if (normalizedRoleIds.length) {
      const validRoleCount = await Role.count({
        where: { id: { [Op.in]: normalizedRoleIds } },
      });
      if (validRoleCount !== normalizedRoleIds.length) {
        throw new AppError('One or more selected roles do not exist', 400, 'INVALID_ROLE');
      }
    }

    const passwordHash = await bcrypt.hash(normalizedPhone, 10);

    const created = await sequelize.transaction(async (t) => {
      const user = await User.create(
        {
          user_type: userType,
          full_name: fullName.trim(),
          email: normalizedEmail,
          phone: normalizedPhone,
          staff_number: staffNumber ? String(staffNumber).trim() : null,
          gender: normalizedGender,
          password_hash: passwordHash,
          must_change_password: true,
          is_active: true,
        },
        { transaction: t }
      );

      if (Array.isArray(roleIds) && roleIds.length > 0) {
        if (req.user.activeRole === 'admin') {
          const superAdminRole = await Role.findOne({
            where: { slug: 'superadmin' },
            transaction: t,
          });
          if (superAdminRole && normalizedRoleIds.includes(superAdminRole.id)) {
            throw new AppError('Only a Superadmin can assign the Superadmin role', 403, 'FORBIDDEN');
          }
        }
        await UserRole.bulkCreate(
          normalizedRoleIds.map((roleId) => ({ user_id: user.id, role_id: roleId })),
          { transaction: t }
        );
      } else if (userType === 'PARENT') {
        const parentRole = await Role.findOne({ where: { slug: 'parent' }, transaction: t });
        if (parentRole) {
          await UserRole.create({ user_id: user.id, role_id: parentRole.id }, { transaction: t });
        }
      }

      if (normalizedSectionIds.length > 0) {
        await UserSection.bulkCreate(
          normalizedSectionIds.map((sectionId) => ({ user_id: user.id, section_id: sectionId })),
          { transaction: t }
        );
      }

      return user;
    });

    return res.status(201).json({
      success: true,
      data: {
        id: created.id,
        full_name: created.full_name,
        user_type: created.user_type,
        email: created.email,
        phone: created.phone,
        staff_number: created.staff_number,
        gender: created.gender,
        must_change_password: created.must_change_password,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteUser(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId < 1) {
      throw new AppError('Invalid user id', 400, 'INVALID_USER');
    }
    if (userId === req.user.id) {
      throw new AppError('You cannot delete your own account', 409, 'CANNOT_DELETE_SELF');
    }

    await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) {
        throw new AppError('User not found', 404, 'USER_NOT_FOUND');
      }
      if (user.user_type !== 'STAFF') {
        throw new AppError('Only staff accounts can be deleted here', 400, 'INVALID_USER_TYPE');
      }
      await assertCanManageTargetUser(req, userId, transaction);

      const superAdminRole = await Role.findOne({
        where: { slug: 'superadmin' },
        transaction,
      });
      if (superAdminRole) {
        const isSuperAdmin = await UserRole.findOne({
          where: { user_id: userId, role_id: superAdminRole.id },
          transaction,
        });
        if (isSuperAdmin && req.user.activeRole !== 'superadmin') {
          throw new AppError('Only a Superadmin can delete a Superadmin account', 403, 'FORBIDDEN');
        }
        if (isSuperAdmin && user.is_active) {
          const remainingActiveSuperadmins = await UserRole.count({
            where: {
              role_id: superAdminRole.id,
              user_id: { [Op.ne]: userId },
            },
            include: [{
              model: User,
              as: 'user',
              where: { is_active: true },
              attributes: [],
              required: true,
            }],
            transaction,
          });
          if (remainingActiveSuperadmins === 0) {
            throw new AppError('At least one active Superadmin account must remain', 409, 'LAST_SUPERADMIN');
          }
        }
      }

      const [timetableCount, attendanceCount, statusCount, paymentCount, parentLinkCount] = await Promise.all([
        TimetableSlot.count({ where: { teacher_id: userId }, transaction }),
        LessonAttendance.count({ where: { marked_by: userId }, transaction }),
        LessonStatusRecord.count({ where: { recorded_by: userId }, transaction }),
        RemedialPayment.count({ where: { recorded_by: userId }, transaction }),
        ParentStudent.count({ where: { parent_id: userId }, transaction }),
      ]);
      if (timetableCount || attendanceCount || statusCount || paymentCount || parentLinkCount) {
        throw new AppError(
          'This staff account has linked timetable, attendance, or payment records. Reassign or retain the account to preserve those records before deleting it.',
          409,
          'USER_HAS_HISTORY',
          { timetableCount, attendanceCount, lessonStatusCount: statusCount, paymentCount, parentLinkCount }
        );
      }

      await Promise.all([
        AcademicChairAssignment.destroy({ where: { user_id: userId }, transaction }),
        PanelHeadAssignment.destroy({ where: { user_id: userId }, transaction }),
        ClassTeacherAssignment.destroy({ where: { user_id: userId }, transaction }),
        UserPermissionOverride.destroy({ where: { user_id: userId }, transaction }),
        UserSection.destroy({ where: { user_id: userId }, transaction }),
        UserRole.destroy({ where: { user_id: userId }, transaction }),
      ]);
      await user.destroy({ transaction });
    });

    return res.json({ success: true, message: 'Staff account deleted' });
  } catch (err) {
    return next(err);
  }
}

async function listParents(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const search = req.query.search ? String(req.query.search).trim() : '';
    const where = { user_type: 'PARENT' };
    const scopedStudentIds = await getScopedStudentIds(getParentManagementScope(req));
    if (scopedStudentIds) {
      const parentLinks = scopedStudentIds.length
        ? await ParentStudent.findAll({
            where: { student_id: { [Op.in]: scopedStudentIds } },
            attributes: ['parent_id'],
            group: ['parent_id'],
          })
        : [];
      where.id = { [Op.in]: parentLinks.map((link) => link.parent_id) };
    }
    if (search) {
      where[Op.or] = [
        { full_name: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
        { phone: { [Op.like]: `%${search}%` } },
      ];
    }

    const { count, rows } = await User.findAndCountAll({
      where,
      attributes: ['id', 'full_name', 'email', 'phone', 'is_active', 'created_at'],
      include: [
        {
          model: ParentStudent,
          as: 'parentLinks',
          attributes: ['id', 'student_id', 'parent_slot', 'relationship'],
          ...(scopedStudentIds ? {
            where: { student_id: { [Op.in]: scopedStudentIds } },
            required: true,
          } : {}),
          include: [{
            model: Student,
            as: 'student',
            attributes: ['id', 'admission_number', 'full_name'],
          }],
        },
      ],
      distinct: true,
      limit,
      offset: (page - 1) * limit,
      order: [['full_name', 'ASC']],
    });

    return res.json({
      success: true,
      data: {
        parents: rows,
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.max(1, Math.ceil(count / limit)),
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listParentStudents(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const search = req.query.search ? String(req.query.search).trim() : '';
    if (search.length < 2) {
      throw new AppError('Enter at least two characters to search for a student', 400, 'STUDENT_SEARCH_REQUIRED');
    }
    const where = {};
    const scopedStudentIds = await getScopedStudentIds(getParentManagementScope(req));
    if (scopedStudentIds) {
      where.id = { [Op.in]: scopedStudentIds };
    }
    if (search) {
      where[Op.or] = [
        { full_name: { [Op.like]: `%${search}%` } },
        { admission_number: { [Op.like]: `%${search}%` } },
      ];
    }

    const { count, rows } = await Student.findAndCountAll({
      where,
      attributes: ['id', 'admission_number', 'full_name', 'current_status'],
      include: [{
        model: ParentStudent,
        as: 'parentLinks',
        attributes: ['id', 'parent_id', 'parent_slot', 'relationship'],
        include: [{
          model: User,
          as: 'parent',
          attributes: ['id', 'full_name', 'phone'],
        }],
      }],
      distinct: true,
      limit,
      offset: (page - 1) * limit,
      order: [['full_name', 'ASC']],
    });

    return res.json({
      success: true,
      data: {
        students: rows,
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.max(1, Math.ceil(count / limit)),
        },
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function createParent(req, res, next) {
  try {
    const { fullName, email, phone, studentLinks } = req.body;
    const result = await createParentWithStudents(
      { fullName, email, phone },
      studentLinks,
      null,
      getParentManagementScope(req)
    );
    return res.status(201).json({
      success: true,
      message: result.created
        ? 'Parent account created and linked to the selected students'
        : 'Existing parent account linked to the selected students',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

async function listRoles(_req, res, next) {
  try {
    const roles = await Role.findAll({
      order: [['hierarchy_rank', 'DESC']],
      include: [
        {
          model: RolePermission,
          as: 'rolePermissions',
          include: [{ model: Permission, as: 'permission', attributes: ['id', 'code', 'module', 'description'] }],
        },
      ],
    });
    return res.json({ success: true, data: roles });
  } catch (err) {
    return next(err);
  }
}

async function assignUserRoles(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId < 1) {
      throw new AppError('Invalid user ID', 400, 'INVALID_USER_ID');
    }
    const { roleIds } = req.body;

    if (!Array.isArray(roleIds) || roleIds.length === 0) {
      throw new AppError('At least one role must be assigned', 400, 'INVALID_ROLES');
    }
    const normalizedRoleIds = [...new Set(roleIds.map(Number))];
    if (normalizedRoleIds.some((roleId) => !Number.isInteger(roleId) || roleId < 1)) {
      throw new AppError('Assign the user to valid roles', 400, 'INVALID_ROLES');
    }

    const user = await User.findOne({ where: { id: userId, user_type: 'STAFF' } });
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    const validRoleCount = await Role.count({
      where: { id: { [Op.in]: normalizedRoleIds } },
    });
    if (validRoleCount !== normalizedRoleIds.length) {
      throw new AppError('One or more selected roles do not exist', 400, 'INVALID_ROLES');
    }

    await sequelize.transaction(async (t) => {
      await assertCanManageTargetUser(req, userId, t);
      if (req.user.activeRole !== 'superadmin') {
        const superAdminRole = await Role.findOne({
          where: { slug: 'superadmin' },
          transaction: t,
        });
        if (superAdminRole && normalizedRoleIds.includes(superAdminRole.id)) {
          throw new AppError('Only a Superadmin can assign the Superadmin role', 403, 'FORBIDDEN');
        }
      }
      await UserRole.destroy({ where: { user_id: userId }, transaction: t });
      await UserRole.bulkCreate(
        normalizedRoleIds.map((roleId) => ({ user_id: userId, role_id: roleId })),
        { transaction: t }
      );
    });

    invalidateAuthContextCache(userId);
    return res.json({ success: true, message: 'User roles updated successfully' });
  } catch (err) {
    return next(err);
  }
}

async function listPermissions(req, res, next) {
  try {
    const hiddenIds = req.user.activeRole === 'admin' ? await getSuperAdminUserIds() : [];
    const visibleIds = await getVisibleStaffIds(req);
    const overrideWhere = {};
    if (hiddenIds.length) overrideWhere.user_id = { [Op.notIn]: hiddenIds };
    if (visibleIds) {
      overrideWhere.user_id = {
        ...(overrideWhere.user_id || {}),
        [Op.in]: visibleIds,
      };
    }
    const [permissions, roles, overrides] = await Promise.all([
      Permission.findAll({ order: [['module', 'ASC'], ['code', 'ASC']] }),
      Role.findAll({
        ...(req.user.activeRole === 'admin' ? { where: { slug: { [Op.ne]: 'superadmin' } } } : {}),
        order: [['hierarchy_rank', 'DESC']],
        include: [
          {
            model: RolePermission,
            as: 'rolePermissions',
            include: [{ model: Permission, as: 'permission', attributes: ['id', 'code'] }],
          },
        ],
      }),
      UserPermissionOverride.findAll({
        ...(Object.keys(overrideWhere).length ? { where: overrideWhere } : {}),
        include: [
          { model: User, as: 'user', attributes: ['id', 'full_name', 'email'] },
          { model: Permission, as: 'permission', attributes: ['id', 'code', 'module'] },
        ],
        order: [['id', 'DESC']],
      }),
    ]);

    return res.json({
      success: true,
      data: { permissions, roles, overrides },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateRolePermissions(req, res, next) {
  try {
    const roleId = Number(req.params.roleId);
    const { permissionIds } = req.body;

    if (!Array.isArray(permissionIds)) {
      throw new AppError('permissionIds array is required', 400, 'INVALID_PERMISSIONS');
    }

    const role = await Role.findByPk(roleId);
    if (!role) {
      throw new AppError('Role not found', 404, 'ROLE_NOT_FOUND');
    }
    if (req.user.activeRole !== 'superadmin' && role.slug === 'superadmin') {
      throw new AppError('Only a Superadmin can manage Superadmin permissions', 403, 'FORBIDDEN');
    }

    const normalizedPermissionIds = [...new Set(permissionIds.map(Number))];
    if (normalizedPermissionIds.some((permissionId) => !Number.isInteger(permissionId) || permissionId < 1)) {
      throw new AppError('Assign the role valid permissions', 400, 'INVALID_PERMISSIONS');
    }
    if (normalizedPermissionIds.length) {
      const validPermissionCount = await Permission.count({
        where: { id: { [Op.in]: normalizedPermissionIds } },
      });
      if (validPermissionCount !== normalizedPermissionIds.length) {
        throw new AppError('One or more selected permissions do not exist', 400, 'INVALID_PERMISSIONS');
      }
    }

    await sequelize.transaction(async (t) => {
      await RolePermission.destroy({ where: { role_id: roleId }, transaction: t });
      if (normalizedPermissionIds.length > 0) {
        await RolePermission.bulkCreate(
          normalizedPermissionIds.map((permissionId) => ({
            role_id: roleId,
            permission_id: permissionId,
          })),
          { transaction: t }
        );
      }
    });

    invalidateAuthContextCache();
    return res.json({ success: true, message: 'Role permissions updated' });
  } catch (err) {
    return next(err);
  }
}

async function upsertUserOverride(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    const permissionId = Number(req.body.permissionId);
    const { effect, reason } = req.body;

    if (!Number.isInteger(userId) || userId < 1) {
      throw new AppError('Invalid user ID', 400, 'INVALID_USER_ID');
    }
    if (!Number.isInteger(permissionId) || permissionId < 1 || !['ALLOW', 'DENY'].includes(effect)) {
      throw new AppError('permissionId and effect (ALLOW/DENY) are required', 400, 'INVALID_OVERRIDE');
    }
    await assertCanManageTargetUser(req, userId);

    const targetUser = await User.findOne({
      where: { id: userId, user_type: 'STAFF' },
      attributes: ['id'],
    });
    if (!targetUser) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    const permission = await Permission.findByPk(permissionId, { attributes: ['id'] });
    if (!permission) {
      throw new AppError('Permission not found', 404, 'PERMISSION_NOT_FOUND');
    }

    const [override] = await UserPermissionOverride.upsert(
      {
        user_id: userId,
        permission_id: permissionId,
        effect,
        reason: reason || null,
      },
      { returning: true }
    );

    invalidateAuthContextCache(userId);
    return res.json({ success: true, data: override });
  } catch (err) {
    return next(err);
  }
}

async function deleteUserOverride(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    const permissionId = Number(req.params.permissionId);

    if (!Number.isInteger(userId) || userId < 1 || !Number.isInteger(permissionId) || permissionId < 1) {
      throw new AppError('Invalid user or permission ID', 400, 'INVALID_OVERRIDE');
    }
    await assertCanManageTargetUser(req, userId);
    await UserPermissionOverride.destroy({
      where: { user_id: userId, permission_id: permissionId },
    });

    invalidateAuthContextCache(userId);
    return res.json({ success: true, message: 'Permission override removed' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listUsers,
  getUser,
  createUser,
  deleteUser,
  listParents,
  listParentStudents,
  createParent,
  listRoles,
  assignUserRoles,
  listPermissions,
  updateRolePermissions,
  upsertUserOverride,
  deleteUserOverride,
};
