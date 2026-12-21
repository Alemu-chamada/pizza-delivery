const express = require('express');
const { body, query } = require('express-validator');
const rateLimit = require('express-rate-limit');
const authController = require('../controllers/auth.controller');
const validate = require('../middleware/validate.middleware');
const requireAuth = require('../middleware/auth.middleware');
const asyncHandler = require('../utils/asyncHandler');
const { PASSWORD_MIN_LENGTH } = require('../config/constants');

const router = express.Router();

// Rate limiter for sensitive auth endpoints only (not /me or /logout)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 15 : 500,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again after 15 minutes.',
    errors: [],
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// 1. Customer Registration
router.post(
  '/register',
  authLimiter,
  validate([
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('password')
      .isLength({ min: PASSWORD_MIN_LENGTH })
      .withMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`),
  ]),
  asyncHandler(authController.register),
);

// 2. Email Verification (6-digit Code & Token Support)
router.post(
  '/verify-code',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('code')
      .trim()
      .isLength({ min: 6, max: 6 })
      .isNumeric()
      .withMessage('A 6-digit verification code is required'),
  ]),
  asyncHandler(authController.verifyCode),
);

router.post(
  '/verify-email',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('code')
      .trim()
      .isLength({ min: 6, max: 6 })
      .isNumeric()
      .withMessage('A 6-digit verification code is required'),
  ]),
  asyncHandler(authController.verifyCode),
);

router.post(
  '/resend-code',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
  ]),
  asyncHandler(authController.resendCode),
);

router.get(
  '/verify-email',
  authLimiter,
  validate([
    query('token').optional(),
    query('code').optional(),
    query('email').optional(),
  ]),
  asyncHandler(authController.verifyEmail),
);

// 3. Customer Login
router.post(
  '/login',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ]),
  asyncHandler(authController.login),
);

// 4. Admin Login
router.post(
  '/admin-login',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ]),
  asyncHandler(authController.adminLogin),
);

// 5. Customer Logout
router.post('/logout', requireAuth, asyncHandler(authController.logout));

// 6. Admin Logout
router.post('/admin-logout', requireAuth, asyncHandler(authController.adminLogout));

// 7. Forgot Password
router.post(
  '/forgot-password',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
  ]),
  asyncHandler(authController.forgotPassword),
);

// 8. Reset Password (6-digit email verification code + new password)
router.post(
  '/reset-password',
  authLimiter,
  validate([
    body('email').trim().isEmail().withMessage('Valid email is required'),
    body('code')
      .trim()
      .isLength({ min: 6, max: 6 })
      .isNumeric()
      .withMessage('A valid 6-digit verification code is required'),
    body('password')
      .optional()
      .isLength({ min: PASSWORD_MIN_LENGTH })
      .withMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`),
    body('newPassword')
      .optional()
      .isLength({ min: PASSWORD_MIN_LENGTH })
      .withMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`),
  ]),
  asyncHandler(authController.resetPassword),
);

// 9. Current User Profile & Self-Service Management (not subject to strict authLimiter)
router.get('/me', requireAuth, asyncHandler(authController.getMe));
router.patch('/profile', requireAuth, asyncHandler(authController.updateMyProfile));
router.patch('/password', requireAuth, asyncHandler(authController.changeMyPassword));

// 10. Google OAuth 2.0 / OpenID Connect (Customers & Linked Admin)
router.get('/google', asyncHandler(authController.initiateGoogleAuth));
router.get('/google/callback', asyncHandler(authController.googleAuthCallback));
router.post(
  '/google',
  authLimiter,
  validate([
    body('idToken').optional().isString(),
    body('credential').optional().isString(),
    body('code').optional().isString(),
    body('portal').optional().isIn(['customer', 'admin']),
  ]),
  asyncHandler(authController.googleLoginPost),
);

module.exports = router;
