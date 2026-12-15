const authService = require('./authService');
const { refreshCookieOptions } = require('../../shared/utils/jwt');
const { normalizePhone } = require('../../shared/utils/phone');

async function loginParent(req, res, next) {
  try {
    const { identifier, password, rememberMe } = req.body;
    const cleanIdentifier = typeof identifier === 'string' ? identifier.trim() : identifier;
    const normalizedPhone = normalizePhone(cleanIdentifier);
    const loginIdentifier = normalizedPhone ? `+${normalizedPhone}` : cleanIdentifier;
    const result = await authService.loginParent({
      identifier: loginIdentifier,
      password,
      rememberMe,
    });
    res.cookie('refresh_token', result.refreshToken, refreshCookieOptions(Boolean(rememberMe)));
    return res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function loginStaff(req, res, next) {
  try {
    const { identifier, password, rememberMe } = req.body;
    const result = await authService.loginStaff({ identifier, password, rememberMe });
    res.cookie('refresh_token', result.refreshToken, refreshCookieOptions(Boolean(rememberMe)));
    return res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function switchRole(req, res, next) {
  try {
    const { roleSlug } = req.body;
    const result = await authService.switchRole(req.user.id, roleSlug);
    res.cookie('refresh_token', result.refreshToken, refreshCookieOptions());
    return res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function refresh(req, res, next) {
  try {
    const token = req.cookies?.refresh_token || req.body?.refreshToken;
    const result = await authService.refreshSession(token);
    res.cookie('refresh_token', result.refreshToken, refreshCookieOptions());
    return res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function me(req, res, next) {
  try {
    const user = await authService.getMe(req.user.id, req.user.activeRole);
    return res.json({
      success: true,
      data: { user },
    });
  } catch (err) {
    return next(err);
  }
}

async function logout(_req, res) {
  const { maxAge: _omit, ...clearOpts } = refreshCookieOptions(false);
  res.clearCookie('refresh_token', clearOpts);
  return res.json({ success: true, message: 'Logged out successfully' });
}

async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    const result = await authService.changePassword(req.user.id, newPassword, currentPassword);
    res.cookie('refresh_token', result.refreshToken, refreshCookieOptions(true));
    return res.json({
      success: true,
      message: 'Password updated successfully',
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function updateProfile(req, res, next) {
  try {
    const result = await authService.updateProfile(req.user.id, req.user.activeRole, req.body);
    return res.json({
      success: true,
      message: 'Profile updated successfully',
      data: { user: result.user },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  loginParent,
  loginStaff,
  switchRole,
  refresh,
  me,
  logout,
  changePassword,
  updateProfile,
};
