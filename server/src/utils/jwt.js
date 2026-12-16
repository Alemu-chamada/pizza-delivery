const jwt = require('jsonwebtoken');
const {
  COOKIE_OPTIONS,
  COOKIE_MAX_AGE,
  JWT_EXPIRY,
  JWT_REMEMBER_EXPIRY,
  AUTH_SESSION_VERSION,
} = require('../config/constants');
const { getJwtSecret } = require('../config/env');

/**
 * Sign a JWT token with the provided payload and current session version.
 * @param {object} payload - Payload containing id, role, and tokenVersion
 * @param {object} [options] - Optional overrides (e.g., rememberMe)
 * @returns {string} Signed JWT token
 */
const signToken = (payload, options = {}) => {
  const expiresIn = options.rememberMe
    ? JWT_REMEMBER_EXPIRY
    : (process.env.JWT_EXPIRY || JWT_EXPIRY);

  return jwt.sign(
    { ...payload, sv: AUTH_SESSION_VERSION },
    getJwtSecret(),
    { expiresIn },
  );
};

/**
 * Verify a JWT token.
 * @param {string} token - JWT token string
 * @returns {object} Decoded payload
 */
const verifyToken = (token) => jwt.verify(token, getJwtSecret());

/**
 * Send JWT in an httpOnly cookie.
 * Uses a browser-session cookie by default (cleared on browser close)
 * unless `rememberMe: true` is explicitly selected.
 * @param {object} res - Express response object
 * @param {string} token - Signed JWT token
 * @param {object} [options] - Optional cookie overrides (`rememberMe`, etc.)
 */
const sendTokenCookie = (res, token, options = {}) => {
  const { rememberMe = false, ...rest } = options;
  const cookieOpts = {
    ...COOKIE_OPTIONS,
    ...rest,
  };
  if (rememberMe) {
    cookieOpts.maxAge = COOKIE_MAX_AGE;
  }
  res.cookie('token', token, cookieOpts);
};

/**
 * Clear the authentication cookie.
 * @param {object} res - Express response object
 */
const clearTokenCookie = (res) => {
  res.clearCookie('token', {
    ...COOKIE_OPTIONS,
  });
  res.cookie('token', '', {
    ...COOKIE_OPTIONS,
    maxAge: 0,
    expires: new Date(0),
  });
};

module.exports = {
  signToken,
  verifyToken,
  sendTokenCookie,
  clearTokenCookie,
};
