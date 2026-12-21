/**
 * Environment configuration and startup validation.
 * Fails fast in production if required secrets are missing or placeholders.
 */

const DEV_JWT_FALLBACK = 'default_jwt_secret_dev_only_change_in_production';

const isPlaceholder = (value) => {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim().toLowerCase();
  return (
    trimmed.length === 0
    || trimmed.includes('placeholder')
    || trimmed.includes('your_')
    || trimmed.includes('change_in_production')
  );
};

/**
 * Retrieve the JWT signing secret.
 * In production, throws if JWT_SECRET is missing, weak, or a placeholder.
 * @returns {string}
 */
const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || isPlaceholder(secret) || secret.length < 32) {
      throw new Error(
        'FATAL: JWT_SECRET must be configured with at least 32 non-placeholder characters in production.',
      );
    }
    return secret;
  }
  return secret || DEV_JWT_FALLBACK;
};

/**
 * Parse comma-separated CLIENT_ORIGIN values into an array of allowed origins.
 * @returns {string[]}
 */
const getClientOrigins = () => {
  const raw = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
};

/**
 * Validate required runtime environment variables before starting the HTTP server.
 */
const validateEnv = () => {
  const env = process.env.NODE_ENV || 'development';
  if (env === 'test') return;

  // Validate JWT secret (throws in production if unsafe)
  getJwtSecret();

  if (env === 'production') {
    const errors = [];

    if (!process.env.MONGO_URI && !process.env.MONGODB_URI) {
      errors.push('MONGO_URI (or MONGODB_URI) is required in production.');
    }

    if (isPlaceholder(process.env.CHAPA_SECRET_KEY)) {
      errors.push('CHAPA_SECRET_KEY must be set to a valid key in production.');
    }

    if (errors.length > 0) {
      throw new Error(`Startup environment validation failed:\n- ${errors.join('\n- ')}`);
    }

    const warnings = [];
    if (isPlaceholder(process.env.CHAPA_WEBHOOK_SECRET)) {
      warnings.push('CHAPA_WEBHOOK_SECRET is not set; falling back to CHAPA_SECRET_KEY for webhook HMAC verification.');
    }
    if (isPlaceholder(process.env.EMAIL_USER) || isPlaceholder(process.env.EMAIL_PASS)) {
      warnings.push('EMAIL_USER / EMAIL_PASS are missing or placeholders; transactional emails will fail.');
    }
    if (isPlaceholder(process.env.ADMIN_ALERT_EMAIL)) {
      warnings.push('ADMIN_ALERT_EMAIL is not configured; low-stock alerts may not reach operations.');
    }
    if (!process.env.CLIENT_ORIGIN) {
      warnings.push('CLIENT_ORIGIN is not set; defaulting to http://localhost:5173.');
    }
    if (process.env.EMAIL_FROM) {
      const fromStr = process.env.EMAIL_FROM.trim().replace(/^["'](.*)["']$/, '$1').trim();
      const hasValidAngle = /^[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$/.test(fromStr);
      const isPlainEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(fromStr);
      if (!hasValidAngle && !isPlainEmail) {
        warnings.push('EMAIL_FROM is not in valid RFC 5322 format (use "Manna Crust <sender@domain.com>").');
      }
    }
    if (process.env.GOOGLE_CALLBACK_URL && !process.env.GOOGLE_CALLBACK_URL.trim().startsWith('https://')) {
      warnings.push('GOOGLE_CALLBACK_URL should use https:// in production and match Google Cloud Console exactly.');
    }
    const clientOrigins = getClientOrigins();
    const callbackUrl = (process.env.GOOGLE_CALLBACK_URL || process.env.SERVER_ORIGIN || '').trim();
    if (clientOrigins[0] && callbackUrl) {
      try {
        const clientHost = new URL(clientOrigins[0]).hostname;
        const serverHost = new URL(callbackUrl).hostname;
        const cookieSameSite = (process.env.COOKIE_SAMESITE || 'strict').toLowerCase();
        if (clientHost !== serverHost && cookieSameSite !== 'none') {
          warnings.push(
            `CLIENT_ORIGIN (${clientHost}) and backend (${serverHost}) are cross-site; set COOKIE_SAMESITE=none so httpOnly JWT cookies persist after OAuth redirects.`,
          );
        }
      } catch {
        // Ignore URL parse error here
      }
    }

    warnings.forEach((warning) => {
      console.warn(`[ENV WARNING] ${warning}`);
    });
  }
};

module.exports = {
  getJwtSecret,
  getClientOrigins,
  validateEnv,
  isPlaceholder,
};
