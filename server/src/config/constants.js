const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days when rememberMe is enabled
const sameSite = (process.env.COOKIE_SAMESITE || 'strict').toLowerCase();
const isSecureCookie = process.env.NODE_ENV === 'production' || sameSite === 'none';

module.exports = {
  LOW_STOCK_DEFAULT: Number(process.env.LOW_STOCK_THRESHOLD) || 20,
  LOW_STOCK_ALERT_COOLDOWN_MS:
    Number(process.env.LOW_STOCK_ALERT_COOLDOWN_MS) || 6 * 60 * 60 * 1000,
  PENDING_ORDER_EXPIRY_MINUTES: Number(process.env.PENDING_ORDER_EXPIRY_MINUTES) || 60,
  PASSWORD_MIN_LENGTH: 8,
  JWT_EXPIRY: '12h',
  JWT_REMEMBER_EXPIRY: '7d',
  AUTH_SESSION_VERSION: 2,
  COOKIE_MAX_AGE,
  BCRYPT_SALT_ROUNDS: 12,
  VERIFICATION_TOKEN_EXPIRY_HOURS: 24,
  VERIFICATION_CODE_EXPIRY_MINUTES: 15,
  VERIFICATION_RESEND_COOLDOWN_SECONDS: 60,
  RESET_CODE_EXPIRY_MINUTES: 15,
  RESET_CODE_RESEND_COOLDOWN_SECONDS: 60,
  RESET_CODE_MAX_ATTEMPTS: 5,
  RESET_TOKEN_EXPIRY_HOURS: 1,
  PRIMARY_ADMIN_EMAIL: 'aliechame07@gmail.com',
  COOKIE_OPTIONS: {
    httpOnly: true,
    secure: isSecureCookie,
    sameSite,
    path: '/',
  },
};
