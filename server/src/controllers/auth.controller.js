const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User.model');
const Admin = require('../models/Admin.model');
const EmailService = require('../services/email.service');
const GoogleAuthService = require('../services/googleAuth.service');
const {
  generateVerificationCode,
  hashToken,
} = require('../utils/generateToken');
const { signToken, sendTokenCookie, clearTokenCookie } = require('../utils/jwt');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const { getClientOrigins } = require('../config/env');
const {
  BCRYPT_SALT_ROUNDS,
  PASSWORD_MIN_LENGTH,
  VERIFICATION_CODE_EXPIRY_MINUTES,
  VERIFICATION_RESEND_COOLDOWN_SECONDS,
  RESET_CODE_EXPIRY_MINUTES,
  RESET_CODE_RESEND_COOLDOWN_SECONDS,
  RESET_CODE_MAX_ATTEMPTS,
} = require('../config/constants');

const unknownResetCooldowns = new Map();

const hashesMatch = (candidateHash, storedHash) => {
  if (!candidateHash || !storedHash || candidateHash.length !== storedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(candidateHash, 'utf8'),
    Buffer.from(storedHash, 'utf8'),
  );
};

const getOAuthStateCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
});

const sanitizeRelativeRedirect = (candidate, fallback) => {
  if (typeof candidate !== 'string') return fallback;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  return trimmed;
};

const getEmailDomain = (email) => {
  const str = String(email || '');
  return str.includes('@') ? str.split('@')[1].toLowerCase() : 'unknown';
};

const findResetAccountByEmail = async (normalizedEmail) => {
  const admin = await Admin.findOne({ email: normalizedEmail });
  if (admin) return admin;
  return User.findOne({ email: normalizedEmail });
};

/**
 * Customer Registration
 * POST /api/auth/register
 */
const register = async (req, res) => {
  const { name, email, password } = req.body;
  const normalizedEmail = email.toLowerCase().trim();

  // Check if account already exists across customer or admin collections
  const [existingUser, existingAdmin] = await Promise.all([
    User.findOne({ email: normalizedEmail }),
    Admin.findOne({ email: normalizedEmail }),
  ]);
  if (existingUser || existingAdmin) {
    return errorResponse(res, 'An account with this email already exists.', 409);
  }

  // Hash password
  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  // Generate 6-digit verification code (code sent in email, SHA-256 hash stored in DB)
  const rawCode = generateVerificationCode();
  const hashedVerificationCode = hashToken(rawCode);
  const verificationTokenExpiry = new Date(
    Date.now() + VERIFICATION_CODE_EXPIRY_MINUTES * 60 * 1000,
  );
  const verificationCodeResendAfter = new Date(
    Date.now() + VERIFICATION_RESEND_COOLDOWN_SECONDS * 1000,
  );

  // Create user with explicit customer role (never trust client role)
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    role: 'customer',
    isVerified: false,
    verificationToken: hashedVerificationCode,
    verificationTokenExpiry,
    verificationCodeResendAfter,
  });

  // Attempt to send verification code email
  try {
    await EmailService.sendVerificationEmail(user.email, rawCode);
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      await User.deleteOne({ _id: user._id }).catch(() => {});
      return errorResponse(
        res,
        'Unable to send verification email right now. Please try again shortly.',
        503,
      );
    }
    if (process.env.NODE_ENV !== 'test') {
      console.error('Failed to send verification email:', err.message);
    }
  }

  return successResponse(
    res,
    {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isVerified: user.isVerified,
      },
      previewCode: process.env.NODE_ENV !== 'production' ? rawCode : undefined,
    },
    201,
    'Registration successful. A 6-digit verification code has been sent to your email.',
  );
};

/**
 * Verify 6-Digit Email Verification Code
 * POST /api/auth/verify-code
 */
const verifyCode = async (req, res) => {
  const { email, code } = req.body;

  if (!email || !code) {
    return errorResponse(res, 'Email and 6-digit verification code are required.', 400);
  }

  const normalizedEmail = email.toLowerCase().trim();
  const normalizedCode = code.toString().trim();

  if (normalizedCode.length !== 6 || !/^\d{6}$/.test(normalizedCode)) {
    return errorResponse(res, 'Verification code must be exactly 6 digits.', 400);
  }

  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    return errorResponse(res, 'Invalid or expired verification code.', 400);
  }

  if (user.isVerified) {
    return errorResponse(res, 'This account is already verified or the code has already been used.', 400);
  }

  if (!user.verificationToken || !user.verificationTokenExpiry) {
    return errorResponse(res, 'No active verification code found. Please request a new one.', 400);
  }

  if (user.verificationTokenExpiry < new Date()) {
    return errorResponse(res, 'Verification code has expired. Please request a new one.', 400);
  }

  const hashedCode = hashToken(normalizedCode);
  if (hashedCode !== user.verificationToken) {
    return errorResponse(res, 'Invalid verification code. Please check and try again.', 400);
  }

  // Activate user and clear code
  user.isVerified = true;
  user.verificationToken = null;
  user.verificationTokenExpiry = null;
  user.verificationCodeResendAfter = null;
  await user.save();

  return successResponse(
    res,
    { isVerified: true },
    200,
    'Email verified successfully. You can now log in.',
  );
};

/**
 * Resend Email Verification Code
 * POST /api/auth/resend-code
 */
const resendCode = async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return errorResponse(res, 'Email is required.', 400);
  }

  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });

  // Anti-enumeration: uniform response if user does not exist
  if (!user) {
    return successResponse(
      res,
      {},
      200,
      'If an unverified account with that email exists, a new verification code has been sent.',
    );
  }

  if (user.isVerified) {
    return successResponse(
      res,
      { isVerified: true },
      200,
      'Account is already verified. You can log in directly.',
    );
  }

  // Rate limiting / cooldown check (60 seconds)
  if (user.verificationCodeResendAfter && user.verificationCodeResendAfter > new Date()) {
    const diffMs = user.verificationCodeResendAfter - Date.now();
    const remainingSeconds = Math.max(1, Math.ceil(diffMs / 1000));
    return res.status(429).json({
      success: false,
      message: `Please wait ${remainingSeconds} seconds before requesting another code.`,
      remainingSeconds,
    });
  }

  // Generate new code — invalidates prior code
  const rawCode = generateVerificationCode();
  const hashedCode = hashToken(rawCode);
  const verificationTokenExpiry = new Date(
    Date.now() + VERIFICATION_CODE_EXPIRY_MINUTES * 60 * 1000,
  );
  const verificationCodeResendAfter = new Date(
    Date.now() + VERIFICATION_RESEND_COOLDOWN_SECONDS * 1000,
  );

  user.verificationToken = hashedCode;
  user.verificationTokenExpiry = verificationTokenExpiry;
  user.verificationCodeResendAfter = verificationCodeResendAfter;
  await user.save();

  try {
    await EmailService.sendVerificationCodeEmail(user.email, rawCode);
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      return errorResponse(
        res,
        'Unable to send verification email right now. Please try again shortly.',
        503,
      );
    }
    if (process.env.NODE_ENV !== 'test') {
      console.error('Failed to resend verification email:', err.message);
    }
  }

  return successResponse(
    res,
    {
      cooldownSeconds: VERIFICATION_RESEND_COOLDOWN_SECONDS,
      previewCode: process.env.NODE_ENV !== 'production' ? rawCode : undefined,
    },
    200,
    'A new verification code has been sent to your email.',
  );
};

/**
 * Verify Email Address (token / code compatibility)
 * GET /api/auth/verify-email?token=<token>
 */
const verifyEmail = async (req, res) => {
  const { token, code, email } = req.query;

  if (code && email) {
    req.body = { email, code };
    return verifyCode(req, res);
  }

  if (!token) {
    return errorResponse(res, 'Verification token is required.', 400);
  }

  const hashedToken = hashToken(token);

  const user = await User.findOne({
    verificationToken: hashedToken,
    verificationTokenExpiry: { $gt: new Date() },
  });

  if (!user) {
    return errorResponse(res, 'Invalid or expired verification token.', 400);
  }

  user.isVerified = true;
  user.verificationToken = null;
  user.verificationTokenExpiry = null;
  user.verificationCodeResendAfter = null;
  await user.save();

  return successResponse(
    res,
    { isVerified: true },
    200,
    'Email verified successfully. You can now log in.',
  );
};

/**
 * Customer & Admin Unified Login
 * POST /api/auth/login
 */
const login = async (req, res) => {
  const { email, password, rememberMe = false } = req.body;
  const normalizedEmail = email.toLowerCase().trim();
  const persistSession = Boolean(rememberMe);

  // 1. Check trusted Admin account first so an admin email always resolves as admin
  const admin = await Admin.findOne({ email: normalizedEmail });
  if (admin) {
    const isPasswordValid = await admin.comparePassword(password);
    if (!isPasswordValid) {
      return errorResponse(res, 'Invalid email or password.', 401);
    }

    const token = signToken({
      id: admin._id,
      role: admin.role,
      tokenVersion: admin.tokenVersion || 0,
    }, { rememberMe: persistSession });
    sendTokenCookie(res, token, { rememberMe: persistSession });

    return successResponse(
      res,
      {
        user: {
          id: admin._id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          isVerified: true,
        },
        admin: {
          id: admin._id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
        },
      },
      200,
      'Admin login successful.',
    );
  }

  // 2. Check Customer account
  const user = await User.findOne({ email: normalizedEmail });
  if (user) {
    const isPasswordValid = await user.comparePassword(password);
    if (isPasswordValid) {
      if (!user.isVerified) {
        return errorResponse(res, 'Please verify your email before logging in.', 403);
      }
      if (user.isRestricted) {
        return errorResponse(res, 'Your account has been restricted. Please contact support.', 403);
      }

      // Issue signed JWT in httpOnly cookie
      const token = signToken({
        id: user._id,
        role: user.role,
        tokenVersion: user.tokenVersion || 0,
      }, { rememberMe: persistSession });
      sendTokenCookie(res, token, { rememberMe: persistSession });

      return successResponse(
        res,
        {
          user: {
            id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            isVerified: user.isVerified,
          },
        },
        200,
        'Login successful.',
      );
    }
  }

  // 3. Neither matched or password was incorrect
  return errorResponse(res, 'Invalid email or password.', 401);
};

/**
 * Admin Login
 * POST /api/auth/admin-login
 */
const adminLogin = async (req, res) => {
  const { email, password, rememberMe = false } = req.body;
  const normalizedEmail = email.toLowerCase().trim();
  const persistSession = Boolean(rememberMe);

  const admin = await Admin.findOne({ email: normalizedEmail });
  if (!admin) {
    return errorResponse(res, 'Invalid admin credentials.', 401);
  }

  const isPasswordValid = await admin.comparePassword(password);
  if (!isPasswordValid) {
    return errorResponse(res, 'Invalid admin credentials.', 401);
  }

  // Issue signed JWT in httpOnly cookie with role=admin
  const token = signToken({
    id: admin._id,
    role: admin.role,
    tokenVersion: admin.tokenVersion || 0,
  }, { rememberMe: persistSession });
  sendTokenCookie(res, token, { rememberMe: persistSession });

  return successResponse(
    res,
    {
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    },
    200,
    'Admin login successful.',
  );
};

/**
 * Customer Logout
 * POST /api/auth/logout
 */
const logout = async (req, res) => {
  if (req.user) {
    const Model = req.user.role === 'admin' ? Admin : User;
    await Model.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  }
  clearTokenCookie(res);
  return successResponse(res, {}, 200, 'Logged out successfully.');
};

/**
 * Admin Logout
 * POST /api/auth/admin-logout
 */
const adminLogout = async (req, res) => {
  if (req.user) {
    await Admin.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  }
  clearTokenCookie(res);
  return successResponse(res, {}, 200, 'Admin logged out successfully.');
};

/**
 * Forgot Password (6-digit email verification code for both Customer and Admin accounts)
 * POST /api/auth/forgot-password
 */
const forgotPassword = async (req, res) => {
  const { email } = req.body;
  if (!email || !/\S+@\S+\.\S+/.test(String(email))) {
    return errorResponse(res, 'Please enter a valid email address.', 400);
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const account = await findResetAccountByEmail(normalizedEmail);
  const now = Date.now();

  if (account) {
    if (account.resetCodeResendAfter && account.resetCodeResendAfter > new Date(now)) {
      const remainingSeconds = Math.max(
        1,
        Math.ceil((account.resetCodeResendAfter.getTime() - now) / 1000),
      );
      return res.status(429).json({
        success: false,
        message: `Please wait ${remainingSeconds} seconds before requesting another reset code.`,
        remainingSeconds,
      });
    }

    const resendAfter = new Date(now + RESET_CODE_RESEND_COOLDOWN_SECONDS * 1000);

    // Handle Google-only customer accounts safely without creating or overwriting a password
    if (!account.passwordHash) {
      account.resetToken = null;
      account.resetTokenExpiry = null;
      account.resetCodeAttempts = 0;
      account.resetCodeResendAfter = resendAfter;
      await account.save();

      if (process.env.NODE_ENV !== 'test' && !EmailService.isConfigured()) {
        console.error('[PasswordReset] SMTP is not validly configured; cannot send Google-only reset notice.', JSON.stringify({
          accountRole: account.role || 'customer',
          recipientDomain: getEmailDomain(account.email),
        }));
      } else {
        try {
          await EmailService.sendGoogleOnlyResetNoticeEmail(account.email);
        } catch (err) {
          if (process.env.NODE_ENV !== 'test') {
            console.error('[PasswordReset] Failed to send Google sign-in reset notice email:', JSON.stringify({
              accountRole: account.role || 'customer',
              recipientDomain: getEmailDomain(account.email),
              code: err?.code || null,
              responseCode: err?.responseCode || null,
              command: err?.command || null,
              message: err?.message || 'Unknown error',
            }));
          }
        }
      }
    } else {
      const rawCode = generateVerificationCode();
      const hashedResetCode = hashToken(rawCode);
      const resetTokenExpiry = new Date(
        now + RESET_CODE_EXPIRY_MINUTES * 60 * 1000,
      );

      account.resetToken = hashedResetCode;
      account.resetTokenExpiry = resetTokenExpiry;
      account.resetCodeResendAfter = resendAfter;
      account.resetCodeAttempts = 0;
      await account.save();

      if (process.env.NODE_ENV !== 'test' && !EmailService.isConfigured()) {
        console.error('[PasswordReset] SMTP is not validly configured; cannot send password reset code email.', JSON.stringify({
          accountRole: account.role || 'customer',
          recipientDomain: getEmailDomain(account.email),
        }));
      } else {
        try {
          await EmailService.sendPasswordResetEmail(account.email, rawCode);
        } catch (err) {
          if (process.env.NODE_ENV !== 'test') {
            console.error('[PasswordReset] Failed to send password reset code email:', JSON.stringify({
              accountRole: account.role || 'customer',
              recipientDomain: getEmailDomain(account.email),
              code: err?.code || null,
              responseCode: err?.responseCode || null,
              command: err?.command || null,
              message: err?.message || 'Unknown error',
            }));
          }
        }
      }
    }
  } else {
    const unknownUntil = unknownResetCooldowns.get(normalizedEmail);
    if (unknownUntil && unknownUntil > now) {
      const remainingSeconds = Math.max(1, Math.ceil((unknownUntil - now) / 1000));
      return res.status(429).json({
        success: false,
        message: `Please wait ${remainingSeconds} seconds before requesting another reset code.`,
        remainingSeconds,
      });
    }
    if (unknownResetCooldowns.size >= 5000) {
      const firstKey = unknownResetCooldowns.keys().next().value;
      unknownResetCooldowns.delete(firstKey);
    }
    unknownResetCooldowns.set(normalizedEmail, now + RESET_CODE_RESEND_COOLDOWN_SECONDS * 1000);
  }

  // Never reveal customer vs admin vs unknown account existence or return the reset code
  return successResponse(
    res,
    { cooldownSeconds: RESET_CODE_RESEND_COOLDOWN_SECONDS },
    200,
    'If an account exists with that email address, a password reset code has been sent.',
  );
};

/**
 * Reset Password using 6-digit verification code (Customer & Admin)
 * POST /api/auth/reset-password
 */
const resetPassword = async (req, res) => {
  const {
    email,
    code,
    password,
    newPassword,
  } = req.body;

  const candidatePassword = password || newPassword;
  const normalizedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
  const normalizedCode = code !== undefined && code !== null ? String(code).trim() : '';

  if (!normalizedEmail || !/\S+@\S+\.\S+/.test(normalizedEmail)) {
    return errorResponse(res, 'Valid email is required.', 400);
  }

  if (!/^\d{6}$/.test(normalizedCode)) {
    return errorResponse(res, 'A valid 6-digit verification code is required.', 400);
  }

  if (!candidatePassword || String(candidatePassword).length < PASSWORD_MIN_LENGTH) {
    return errorResponse(
      res,
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
      400,
    );
  }

  const account = await findResetAccountByEmail(normalizedEmail);

  if (!account) {
    return errorResponse(res, 'Invalid or expired password reset code.', 400);
  }

  // Google-only accounts without local passwords must never silently gain a password via reset
  if (!account.passwordHash) {
    return errorResponse(
      res,
      'This account uses Google Sign-In and does not have a local password. Please continue with Google.',
      400,
    );
  }

  if (!account.resetToken || !account.resetTokenExpiry) {
    return errorResponse(res, 'Invalid or expired password reset code.', 400);
  }

  if (account.resetTokenExpiry <= new Date()) {
    account.resetToken = null;
    account.resetTokenExpiry = null;
    account.resetCodeAttempts = 0;
    await account.save();
    return errorResponse(res, 'Password reset code has expired. Please request a new one.', 400);
  }

  if ((account.resetCodeAttempts || 0) >= RESET_CODE_MAX_ATTEMPTS) {
    account.resetToken = null;
    account.resetTokenExpiry = null;
    await account.save();
    return errorResponse(
      res,
      'Too many incorrect verification attempts. Please request a new reset code.',
      429,
    );
  }

  const hashedCode = hashToken(normalizedCode);
  if (!hashesMatch(hashedCode, account.resetToken)) {
    account.resetCodeAttempts = (account.resetCodeAttempts || 0) + 1;
    const exceeded = account.resetCodeAttempts >= RESET_CODE_MAX_ATTEMPTS;
    if (exceeded) {
      account.resetToken = null;
      account.resetTokenExpiry = null;
    }
    await account.save();

    if (exceeded) {
      return errorResponse(
        res,
        'Too many incorrect verification attempts. Please request a new reset code.',
        429,
      );
    }
    return errorResponse(res, 'Invalid or expired password reset code.', 400);
  }

  // Hash new password, clear reset code state, and revoke all existing JWT sessions
  const newPasswordHash = await bcrypt.hash(String(candidatePassword), BCRYPT_SALT_ROUNDS);
  account.passwordHash = newPasswordHash;
  account.resetToken = null;
  account.resetTokenExpiry = null;
  account.resetCodeResendAfter = null;
  account.resetCodeAttempts = 0;
  account.tokenVersion = (account.tokenVersion || 0) + 1;
  await account.save();

  clearTokenCookie(res);

  return successResponse(
    res,
    {},
    200,
    'Password has been reset successfully. You can now log in.',
  );
};

/**
 * Initiate Google OAuth 2.0 flow
 * GET /api/auth/google
 */
const initiateGoogleAuth = async (req, res) => {
  const clientOrigin = getClientOrigins()[0] || 'http://localhost:5173';
  const from = sanitizeRelativeRedirect(req.query.from, '/login');
  const defaultReturn = from === '/admin/login' ? '/admin' : '/dashboard';
  const returnTo = sanitizeRelativeRedirect(req.query.returnTo, defaultReturn);
  const portal = (
    req.query.portal === 'admin'
    || from === '/admin/login'
    || returnTo.startsWith('/admin')
  )
    ? 'admin'
    : 'customer';

  if (!GoogleAuthService.isConfigured()) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[GoogleOAuth] OAuth initiation blocked: missing or invalid Google OAuth configuration.');
    }
    return res.redirect(`${clientOrigin}${from}?error=google_oauth_not_configured`);
  }

  const nonce = crypto.randomBytes(16).toString('hex');
  const statePayload = JSON.stringify({
    nonce,
    returnTo,
    from,
    portal,
  });
  const state = Buffer.from(statePayload).toString('base64url');

  res.cookie('google_oauth_state', nonce, {
    ...getOAuthStateCookieOptions(),
    maxAge: 10 * 60 * 1000,
  });

  const authUrl = GoogleAuthService.getAuthorizationUrl(state);
  return res.redirect(authUrl);
};

/**
 * Handle Google OAuth 2.0 callback
 * GET /api/auth/google/callback
 */
const googleAuthCallback = async (req, res) => {
  const clientOrigin = getClientOrigins()[0] || 'http://localhost:5173';
  const stateCookieOpts = getOAuthStateCookieOptions();

  if (req.query.error) {
    res.clearCookie('google_oauth_state', stateCookieOpts);
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[GoogleOAuth] Provider returned error on callback:', JSON.stringify({
        error: String(req.query.error),
      }));
    }
    if (req.query.error === 'access_denied') {
      return res.redirect(`${clientOrigin}/login?error=google_cancelled`);
    }
    return res.redirect(`${clientOrigin}/login?error=oauth_failed`);
  }

  const { code, state } = req.query;
  if (!code || !state) {
    res.clearCookie('google_oauth_state', stateCookieOpts);
    return res.redirect(`${clientOrigin}/login?error=invalid_request`);
  }

  let stateData = {};
  try {
    stateData = JSON.parse(Buffer.from(state, 'base64url').toString('utf8'));
  } catch (parseErr) {
    // Default to empty state data
  }

  const errorRedirectTarget = sanitizeRelativeRedirect(stateData.from, '/login');

  const storedNonce = req.cookies?.google_oauth_state;
  res.clearCookie('google_oauth_state', stateCookieOpts);

  if (process.env.NODE_ENV !== 'test' && (!storedNonce || storedNonce !== stateData.nonce)) {
    console.warn('[GoogleOAuth] State validation failed:', JSON.stringify({
      hasStateCookie: Boolean(storedNonce),
      hasStateNonce: Boolean(stateData.nonce),
      requestHost: req.hostname,
      expectedCallbackUrl: (process.env.GOOGLE_CALLBACK_URL || '').trim() || 'default',
    }));
    return res.redirect(`${clientOrigin}${errorRedirectTarget}?error=invalid_state`);
  }

  const requestedReturnTo = sanitizeRelativeRedirect(stateData.returnTo, '/dashboard');

  const portal = stateData.portal === 'admin' ? 'admin' : 'customer';

  try {
    const payload = await GoogleAuthService.exchangeCodeForPayload(code);
    const account = await GoogleAuthService.processGoogleUser(payload, { portal });
    const token = signToken({
      id: account._id,
      role: account.role,
      tokenVersion: account.tokenVersion || 0,
    });
    sendTokenCookie(res, token);

    let safeReturnTo = requestedReturnTo;
    if (account.role === 'admin') {
      const hasSpecificReturn = requestedReturnTo
        && requestedReturnTo !== '/dashboard'
        && requestedReturnTo !== '/login'
        && requestedReturnTo.startsWith('/')
        && !requestedReturnTo.startsWith('//');
      safeReturnTo = hasSpecificReturn ? requestedReturnTo : '/admin';
    } else if (safeReturnTo.startsWith('/admin')) {
      safeReturnTo = '/dashboard';
    }

    return res.redirect(`${clientOrigin}${safeReturnTo}`);
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[GoogleOAuth] Callback authentication failed:', JSON.stringify({
        code: err?.code || null,
        statusCode: err?.statusCode || null,
        googleError: err?.response?.data?.error || null,
        googleErrorDescription: err?.response?.data?.error_description || null,
        portal,
        message: err?.message || 'OAuth failure',
      }));
    }
    if (err.code === 'ACCOUNT_RESTRICTED') {
      return res.redirect(`${clientOrigin}${errorRedirectTarget}?error=account_restricted`);
    }
    if (err.code === 'ADMIN_OAUTH_UNAUTHORIZED') {
      return res.redirect(`${clientOrigin}${errorRedirectTarget}?error=admin_oauth_unauthorized`);
    }
    if (err.code === 'GOOGLE_ACCOUNT_MISMATCH') {
      return res.redirect(`${clientOrigin}${errorRedirectTarget}?error=google_account_mismatch`);
    }
    if (err.code === 'GOOGLE_EMAIL_NOT_VERIFIED') {
      return res.redirect(`${clientOrigin}${errorRedirectTarget}?error=unverified_google_email`);
    }
    return res.redirect(`${clientOrigin}${errorRedirectTarget}?error=oauth_failed`);
  }
};

/**
 * Direct Google token login (GIS / ID token / code)
 * POST /api/auth/google
 */
const googleLoginPost = async (req, res) => {
  if (!GoogleAuthService.isConfigured() && process.env.NODE_ENV !== 'test') {
    return errorResponse(res, 'Google OAuth is not configured on the server.', 503);
  }

  const {
    idToken,
    credential,
    code,
    portal,
  } = req.body;
  const tokenToVerify = idToken || credential;

  if (!tokenToVerify && !code) {
    return errorResponse(res, 'Google idToken, credential, or code is required.', 400);
  }

  try {
    let payload;
    if (code) {
      payload = await GoogleAuthService.exchangeCodeForPayload(code);
    } else {
      payload = await GoogleAuthService.verifyGoogleIdToken(tokenToVerify);
    }

    const account = await GoogleAuthService.processGoogleUser(payload, {
      portal: portal === 'admin' ? 'admin' : 'customer',
    });
    const token = signToken({
      id: account._id,
      role: account.role,
      tokenVersion: account.tokenVersion || 0,
    });
    sendTokenCookie(res, token);

    return successResponse(
      res,
      {
        user: {
          id: account._id,
          name: account.name,
          email: account.email,
          role: account.role,
          isVerified: account.role === 'admin' ? true : account.isVerified,
        },
      },
      200,
      'Google authentication successful.',
    );
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[GoogleOAuth] Direct Google login failed:', JSON.stringify({
        code: err?.code || null,
        statusCode: err?.statusCode || null,
        portal: portal === 'admin' ? 'admin' : 'customer',
        message: err?.message || 'Google authentication failed',
      }));
    }
    const statusCode = err.statusCode || 401;
    return errorResponse(res, err.message || 'Google authentication failed.', statusCode);
  }
};

const formatSessionUser = (account, hasPassword) => {
  const isAdmin = account.role === 'admin';
  const adminProvider = account.googleId ? 'local+google' : 'local';
  return {
    id: account._id,
    name: account.name,
    email: account.email,
    role: account.role,
    isVerified: isAdmin ? true : account.isVerified,
    googleLinked: Boolean(account.googleId),
    authProvider: isAdmin ? adminProvider : (account.authProvider || 'local'),
    hasPassword,
    createdAt: account.createdAt,
  };
};

/**
 * Current User Profile / Session
 * GET /api/auth/me
 */
const getMe = async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const Model = isAdmin ? Admin : User;
  const hasPassword = Boolean(
    await Model.exists({ _id: req.user._id, passwordHash: { $nin: [null, ''] } }),
  );

  return successResponse(res, {
    user: formatSessionUser(req.user, hasPassword),
  });
};

/**
 * Update authenticated user's own profile name (customer or admin)
 * PATCH /api/auth/profile
 */
const updateMyProfile = async (req, res) => {
  const { name } = req.body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return errorResponse(res, 'Name cannot be empty.', 400);
  }

  const isAdmin = req.user.role === 'admin';
  const Model = isAdmin ? Admin : User;
  const account = await Model.findById(req.user._id);
  if (!account) {
    return errorResponse(res, 'Account not found.', 404);
  }

  account.name = name.trim().slice(0, 120);
  await account.save();

  const hasPassword = Boolean(account.passwordHash);
  return successResponse(
    res,
    {
      user: formatSessionUser(account, hasPassword),
    },
    200,
    'Profile updated successfully.',
  );
};

/**
 * Change authenticated user's own password (customer or admin with local password)
 * PATCH /api/auth/password
 */
const changeMyPassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return errorResponse(res, 'Current password and new password are required.', 400);
  }
  if (String(newPassword).length < PASSWORD_MIN_LENGTH) {
    return errorResponse(
      res,
      `New password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
      400,
    );
  }

  const isAdmin = req.user.role === 'admin';
  const Model = isAdmin ? Admin : User;
  const account = await Model.findById(req.user._id);
  if (!account) {
    return errorResponse(res, 'Account not found.', 404);
  }

  if (!account.passwordHash) {
    return errorResponse(
      res,
      'This account uses Google Sign-In and does not have a local password.',
      400,
    );
  }

  const isMatch = await account.comparePassword(currentPassword);
  if (!isMatch) {
    return errorResponse(res, 'Current password is incorrect.', 401);
  }

  account.passwordHash = await bcrypt.hash(String(newPassword), BCRYPT_SALT_ROUNDS);
  account.tokenVersion = (account.tokenVersion || 0) + 1;
  await account.save();

  const freshToken = signToken({
    id: account._id,
    role: account.role,
    tokenVersion: account.tokenVersion,
  });
  sendTokenCookie(res, freshToken);

  return successResponse(res, {}, 200, 'Password updated successfully.');
};

module.exports = {
  register,
  verifyEmail,
  verifyCode,
  resendCode,
  login,
  adminLogin,
  logout,
  adminLogout,
  forgotPassword,
  resetPassword,
  initiateGoogleAuth,
  googleAuthCallback,
  googleLoginPost,
  getMe,
  updateMyProfile,
  changeMyPassword,
};
