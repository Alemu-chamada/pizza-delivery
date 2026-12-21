const { verifyToken, clearTokenCookie } = require('../utils/jwt');
const { AUTH_SESSION_VERSION } = require('../config/constants');
const { errorResponse } = require('../utils/apiResponse');
const User = require('../models/User.model');
const Admin = require('../models/Admin.model');

/**
 * Authentication middleware.
 * Verifies JWT from httpOnly cookie, validates session version & tokenVersion,
 * and attaches account to req.user.
 */
const requireAuth = async (req, res, next) => {
  const token = req.cookies && req.cookies.token;

  if (!token) {
    return errorResponse(res, 'Authentication required. No token provided.', 401);
  }

  try {
    const decoded = verifyToken(token);

    if (decoded.sv !== AUTH_SESSION_VERSION) {
      clearTokenCookie(res);
      return errorResponse(res, 'Session expired. Please sign in again.', 401);
    }

    let account;
    if (decoded.role === 'admin') {
      account = await Admin.findById(decoded.id).select(
        '-passwordHash -resetToken -resetTokenExpiry -resetCodeResendAfter -resetCodeAttempts',
      );
    } else {
      account = await User.findById(decoded.id).select(
        '-passwordHash -verificationToken -verificationTokenExpiry -verificationCodeResendAfter -resetToken -resetTokenExpiry -resetCodeResendAfter -resetCodeAttempts',
      );
    }

    if (!account) {
      clearTokenCookie(res);
      return errorResponse(res, 'Account no longer exists.', 401);
    }

    if (account.role === 'customer' && account.isRestricted) {
      clearTokenCookie(res);
      return errorResponse(res, 'Your account has been restricted. Please contact support.', 403);
    }

    if (
      decoded.tokenVersion !== undefined
      && account.tokenVersion !== undefined
      && decoded.tokenVersion !== account.tokenVersion
    ) {
      clearTokenCookie(res);
      return errorResponse(res, 'Session has been revoked. Please log in again.', 401);
    }

    req.user = account;
    return next();
  } catch (error) {
    clearTokenCookie(res);
    return errorResponse(res, 'Invalid or expired authentication token.', 401);
  }
};

module.exports = requireAuth;
