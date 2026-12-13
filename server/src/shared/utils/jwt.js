const jwt = require('jsonwebtoken');

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'dev_remedial_access_secret_32_chars_min';
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev_remedial_refresh_secret_32_chars_min';

// Production must never fall back to the well-known development secrets.
if (process.env.NODE_ENV === 'production') {
  const devDefaults = [
    'dev_remedial_access_secret_32_chars_min',
    'dev_remedial_refresh_secret_32_chars_min',
  ];
  if (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET
    || devDefaults.includes(process.env.JWT_ACCESS_SECRET)
    || devDefaults.includes(process.env.JWT_REFRESH_SECRET)
    || process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set to distinct strong values in production');
  }
}
const ACCESS_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || '15m';
const REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '7d';

function signAccessToken(payload) {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_EXPIRES_IN });
}

function signRefreshToken(payload, expiresIn = REFRESH_EXPIRES_IN) {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn });
}

function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_SECRET);
}

function verifyRefreshToken(token) {
  return jwt.verify(token, REFRESH_SECRET);
}

function refreshCookieOptions(rememberMe = true) {
  const isProd = process.env.NODE_ENV === 'production';
  const opts = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'strict' : 'lax',
    path: '/api/auth',
  };
  if (rememberMe) {
    opts.maxAge = 30 * 24 * 60 * 60 * 1000;
  }
  return opts;
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  refreshCookieOptions,
};
