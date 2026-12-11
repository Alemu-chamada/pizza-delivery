const jwt = require('jsonwebtoken');
const { COOKIE_OPTIONS, JWT_EXPIRY } = require('../config/constants');
const { getJwtSecret } = require('../config/env');

/**
 * Sign a JWT token with the provided payload.
 * @param {object} payload - Payload containing id, role, and tokenVersion
 * @returns {string} Signed JWT token
 */
const signToken = (payload) => jwt.sign(payload, getJwtSecret(), {
  expiresIn: process.env.JWT_EXPIRY || JWT_EXPIRY,
});

/**
 * Verify a JWT token.
 * @param {string} token - JWT token string
 * @returns {object} Decoded payload
 */
const verifyToken = (token) => jwt.verify(token, getJwtSecret());

/**
 * Send JWT in an httpOnly cookie.
 * @param {object} res - Express response object
 * @param {string} token - Signed JWT token
 * @param {object} [options] - Optional cookie overrides
 */
const sendTokenCookie = (res, token, options = {}) => {
  res.cookie('token', token, { ...COOKIE_OPTIONS, ...options });
};

/**
 * Clear the authentication cookie.
 * @param {object} res - Express response object
 */
const clearTokenCookie = (res) => {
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
