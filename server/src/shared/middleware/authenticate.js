const { verifyAccessToken } = require('../utils/jwt');
const { AppError } = require('./errorHandler');
const { User, Role, UserRole } = require('../../database/models');

async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : req.cookies?.access_token;

    if (!token) {
      return next(new AppError('Please sign in to continue.', 401, 'UNAUTHENTICATED'));
    }

    const decoded = verifyAccessToken(token);
    const user = await User.findByPk(decoded.userId, {
      attributes: [
        'id',
        'user_type',
        'full_name',
        'email',
        'phone',
        'staff_number',
        'must_change_password',
        'is_active',
      ],
      include: [
        {
          model: UserRole,
          as: 'userRoles',
          include: [{ model: Role, as: 'role' }],
        },
      ],
    });

    if (!user || !user.is_active) {
      return next(new AppError('This account is unavailable. Contact an administrator if you need help.', 401, 'USER_INACTIVE'));
    }

    const assignedRoles = (user.userRoles || [])
      .map((ur) => ur.role)
      .filter(Boolean)
      .sort((a, b) => b.hierarchy_rank - a.hierarchy_rank);

    let activeRoleObj = null;
    if (decoded.activeRole) {
      activeRoleObj = assignedRoles.find((r) => r.slug === decoded.activeRole) || null;
    }
    if (!activeRoleObj && assignedRoles.length > 0) {
      activeRoleObj = assignedRoles[0];
    }

    req.user = {
      id: user.id,
      userType: user.user_type,
      fullName: user.full_name,
      email: user.email,
      phone: user.phone,
      staffNumber: user.staff_number,
      mustChangePassword: Boolean(user.must_change_password),
      activeRole: activeRoleObj ? activeRoleObj.slug : user.user_type === 'PARENT' ? 'parent' : null,
      activeRoleId: activeRoleObj ? activeRoleObj.id : null,
      activeRoleName: activeRoleObj ? activeRoleObj.name : user.user_type === 'PARENT' ? 'Parent' : null,
      hierarchyRank: activeRoleObj ? activeRoleObj.hierarchy_rank : 0,
      roles: assignedRoles.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        hierarchyRank: r.hierarchy_rank,
      })),
    };

    const allowedDuringPasswordChange = [
      '/api/auth/change-password',
      '/api/auth/me',
      '/api/auth/logout',
    ];
    if (
      user.must_change_password &&
      !allowedDuringPasswordChange.some((path) => req.originalUrl.split('?')[0] === path)
    ) {
      return next(
        new AppError('You must change your password before continuing', 403, 'PASSWORD_CHANGE_REQUIRED')
      );
    }

    return next();
  } catch (err) {
    return next(new AppError('Your session has expired. Please sign in again.', 401, 'INVALID_TOKEN'));
  }
}

module.exports = { authenticate };
