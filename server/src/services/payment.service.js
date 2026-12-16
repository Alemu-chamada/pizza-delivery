const crypto = require('crypto');

/**
 * Chapa Payment Service
 * Supports both:
 *  - Chapa API v1 (https://api.chapa.co/v1, CHASECK_TEST_ / CHASECK_LIVE_ keys)
 *  - Chapa API v2 (https://api.chapa.global/v2, CHAPA_TEST_ / CHAPA_LIVE_ keys)
 */

const CHAPA_REQUEST_TIMEOUT_MS = 15000;

/**
 * Safely extract a human-readable message from Chapa error responses
 * (Chapa often returns nested objects in `data.message`).
 * @param {any} payload
 * @param {string} fallback
 * @returns {string}
 */
const extractSafeErrorMessage = (payload, fallback) => {
  if (!payload) return fallback;
  const rawMsg = payload.message ?? payload.error ?? payload.detail;
  if (typeof rawMsg === 'string' && rawMsg.trim()) {
    return rawMsg.trim();
  }
  if (rawMsg && typeof rawMsg === 'object') {
    const parts = [];
    Object.entries(rawMsg).forEach(([field, val]) => {
      if (Array.isArray(val)) {
        parts.push(`${field}: ${val.join(', ')}`);
      } else if (typeof val === 'string') {
        parts.push(`${field}: ${val}`);
      } else if (val !== null && val !== undefined) {
        parts.push(`${field}: ${JSON.stringify(val)}`);
      }
    });
    if (parts.length > 0) return parts.join('; ');
  }
  return fallback;
};

/**
 * Safe structured diagnostic logger.
 * Never logs CHAPA_SECRET_KEY, Authorization headers, or sensitive customer PII.
 */
const logPaymentDiagnostic = (level, info) => {
  if (process.env.NODE_ENV === 'test') return;
  const entry = {
    scope: 'chapa-payment',
    timestamp: new Date().toISOString(),
    operation: info.operation || 'unknown',
    apiVersion: info.apiVersion || 'unknown',
    txRef: info.txRef || null,
    httpStatus: info.httpStatus ?? null,
    message: info.message || '',
  };
  if (process.env.NODE_ENV !== 'production' && info.details) {
    entry.details = info.details;
  }
  const logger = level === 'error' ? console.error : console.info;
  logger('[PAYMENT DIAGNOSTIC]', JSON.stringify(entry));
};

/**
 * Determine Chapa API version and normalized base URL from environment configuration.
 * - Keys starting with `CHAPA_TEST_` / `CHAPA_LIVE_` or URLs pointing to `api.chapa.global`
 *   use Chapa API v2 (`/v2`).
 * - Keys starting with `CHASECK_` or URLs pointing to `api.chapa.co` use Chapa API v1 (`/v1`).
 * @param {string} [overrideVersion]
 * @returns {{ baseUrl: string, apiVersion: 'v1' | 'v2' }}
 */
const getChapaConfig = (overrideVersion) => {
  const secretKey = (process.env.CHAPA_SECRET_KEY || '').trim();
  const rawBase = (process.env.CHAPA_BASE_URL || '').trim().replace(/\/+$/, '');

  let apiVersion = overrideVersion;
  if (!apiVersion) {
    if (
      rawBase.includes('/v2')
      || rawBase.includes('api.chapa.global')
      || secretKey.startsWith('CHAPA_TEST_')
      || secretKey.startsWith('CHAPA_LIVE_')
    ) {
      apiVersion = 'v2';
    } else {
      apiVersion = 'v1';
    }
  }

  let baseUrl = rawBase;
  if (!baseUrl) {
    baseUrl = apiVersion === 'v2'
      ? 'https://api.chapa.global/v2'
      : 'https://api.chapa.co/v1';
  } else if (apiVersion === 'v2') {
    if (baseUrl.endsWith('/v1')) {
      baseUrl = `${baseUrl.slice(0, -3)}/v2`;
    } else if (!baseUrl.endsWith('/v2')) {
      baseUrl += '/v2';
    }
  } else if (baseUrl.endsWith('/v2')) {
    baseUrl = `${baseUrl.slice(0, -3)}/v1`;
  } else if (!baseUrl.endsWith('/v1')) {
    baseUrl += '/v1';
  }

  return { baseUrl, apiVersion };
};

/**
 * Generate a unique transaction reference for an order.
 * Chapa requires tx_ref / merchant_reference to be at most 20 characters long.
 * Format: mc-<base36 timestamp>-<6 hex chars> <= 20 chars.
 *
 * @returns {string} Unique transaction reference (<= 20 characters)
 */
const generateTxRef = () => {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(4).toString('hex').slice(0, 7);
  return `mc-${ts}-${rand}`.slice(0, 20);
};

/**
 * Perform fetch with timeout so Chapa hangs fail cleanly instead of timing out the Express socket.
 */
const fetchWithTimeout = async (url, options) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHAPA_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    const wrapped = new Error(
      err.name === 'AbortError'
        ? 'Chapa payment gateway request timed out'
        : `Unable to reach Chapa payment gateway: ${err.message}`,
    );
    wrapped.status = 502;
    wrapped.isGatewayError = true;
    wrapped.cause = err;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Initialize a Chapa hosted checkout session.
 * @param {object} params
 * @param {number} params.amount - Authoritative price in ETB (major units)
 * @param {string} [params.currency='ETB'] - Currency, default ETB
 * @param {string} params.email - Customer email
 * @param {string} [params.firstName='Customer'] - Customer first name
 * @param {string} [params.lastName='User'] - Customer last name
 * @param {string} params.txRef - Unique transaction reference (<= 20 chars)
 * @param {string} [params.callbackUrl] - Server-to-server webhook callback URL
 * @param {string} [params.returnUrl] - Browser return URL
 * @param {object} [params.customization] - Title/description for checkout page (v1)
 * @returns {Promise<object>} Checkout URL, status, API version, and provider reference
 */
const initializeTransaction = async ({
  amount,
  currency = 'ETB',
  email,
  firstName = 'Customer',
  lastName = 'User',
  txRef,
  callbackUrl,
  returnUrl,
  customization,
}) => {
  const secretKey = (process.env.CHAPA_SECRET_KEY || '').trim();
  if (!secretKey) {
    const err = new Error('CHAPA_SECRET_KEY is not configured in environment variables');
    err.status = 500;
    err.isConfigError = true;
    throw err;
  }

  const { baseUrl, apiVersion } = getChapaConfig();
  const normalizedCurrency = (currency || 'ETB').toUpperCase();
  const safeFirstName = (firstName || 'Customer').trim() || 'Customer';
  const safeLastName = (lastName || 'User').trim() || 'User';
  const safeEmail = (email || '').trim();

  const hasHttpsCallback = callbackUrl && typeof callbackUrl === 'string' && callbackUrl.startsWith('https://');
  const hasHttpsReturn = returnUrl && typeof returnUrl === 'string' && returnUrl.startsWith('https://');

  let endpoint;
  let headers;
  let payload;

  if (apiVersion === 'v2') {
    endpoint = `${baseUrl}/payments/hosted`;
    headers = {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': txRef,
    };
    payload = {
      amount: Math.round(Number(amount) * 100), // Chapa v2 expects integer minor units (cents)
      currency: normalizedCurrency,
      merchant_reference: txRef,
      customer: {
        email: safeEmail,
        first_name: safeFirstName,
        last_name: safeLastName,
      },
    };
    if (hasHttpsReturn) {
      payload.return_url = returnUrl;
    }
    if (hasHttpsCallback) {
      payload.callback_url = callbackUrl;
    }
  } else {
    endpoint = `${baseUrl}/transaction/initialize`;
    headers = {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    };
    payload = {
      amount: Number(amount).toString(),
      currency: normalizedCurrency,
      email: safeEmail,
      first_name: safeFirstName,
      last_name: safeLastName,
      tx_ref: txRef,
      customization: customization || {
        title: 'Manna Crust',
        description: 'Handcrafted Artisan Pizza Order',
      },
    };
    if (hasHttpsCallback) {
      payload.callback_url = callbackUrl;
    }
    if (hasHttpsReturn) {
      payload.return_url = returnUrl;
    }
  }

  let response;
  try {
    response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch (networkErr) {
    logPaymentDiagnostic('error', {
      operation: 'initializeTransaction',
      apiVersion,
      txRef,
      httpStatus: networkErr.status || 502,
      message: networkErr.message,
    });
    throw networkErr;
  }

  const data = await response.json().catch(() => ({}));
  const checkoutUrl = data?.data?.checkout_url || data?.checkout_url || null;
  const providerReference = data?.data?.reference
    || data?.reference
    || data?.data?.payment_reference
    || null;

  if (!response.ok || (data.status && data.status !== 'success') || !checkoutUrl) {
    const errorMsg = extractSafeErrorMessage(
      data,
      `Chapa initialization failed with HTTP ${response.status}`,
    );
    logPaymentDiagnostic('error', {
      operation: 'initializeTransaction',
      apiVersion,
      txRef,
      httpStatus: response.status,
      message: errorMsg,
      details: process.env.NODE_ENV !== 'production' ? { chapaStatus: data?.status } : undefined,
    });
    const err = new Error(errorMsg);
    err.status = response.status >= 400 ? response.status : 502;
    err.isGatewayError = true;
    err.details = data;
    throw err;
  }

  logPaymentDiagnostic('info', {
    operation: 'initializeTransaction',
    apiVersion,
    txRef,
    httpStatus: response.status,
    message: 'Initialized Chapa checkout session',
  });

  return {
    checkoutUrl,
    status: data.status || 'success',
    apiVersion,
    providerReference,
    raw: data,
  };
};

/**
 * Authoritatively verify a transaction directly with Chapa's API.
 * @param {string} txRef - The unique transaction reference (or providerReference)
 * @param {object} [options]
 * @param {'v1'|'v2'} [options.apiVersion] - Optional API version override from PaymentAttempt
 * @returns {Promise<object>} Verified transaction details in major ETB units
 */
const verifyTransaction = async (txRef, options = {}) => {
  const secretKey = (process.env.CHAPA_SECRET_KEY || '').trim();
  if (!secretKey) {
    const err = new Error('CHAPA_SECRET_KEY is not configured in environment variables');
    err.status = 500;
    err.isConfigError = true;
    throw err;
  }

  if (!txRef) {
    const err = new Error('Transaction reference (txRef) is required for Chapa verification');
    err.status = 400;
    throw err;
  }

  const { baseUrl, apiVersion } = getChapaConfig(options.apiVersion);
  const url = apiVersion === 'v2'
    ? `${baseUrl}/payments/${encodeURIComponent(txRef)}/verify`
    : `${baseUrl}/transaction/verify/${encodeURIComponent(txRef)}`;

  let response;
  try {
    response = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secretKey}`,
      },
    });
  } catch (networkErr) {
    logPaymentDiagnostic('error', {
      operation: 'verifyTransaction',
      apiVersion,
      txRef,
      httpStatus: networkErr.status || 502,
      message: networkErr.message,
    });
    throw networkErr;
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok || (data.status && data.status !== 'success')) {
    const errorMsg = extractSafeErrorMessage(
      data,
      `Chapa verification failed with HTTP ${response.status}`,
    );
    logPaymentDiagnostic('error', {
      operation: 'verifyTransaction',
      apiVersion,
      txRef,
      httpStatus: response.status,
      message: errorMsg,
    });
    const err = new Error(errorMsg);
    err.status = response.status >= 400 ? response.status : 502;
    err.isGatewayError = true;
    err.details = data;
    throw err;
  }

  const txData = data.data || {};
  const rawStatus = (txData.status || '').toString().trim().toLowerCase();
  let normalizedStatus = rawStatus;
  if (rawStatus === 'canceled') normalizedStatus = 'cancelled';

  const rawAmount = Number(txData.amount);
  const rawCharge = Number(txData.charge ?? txData.fee ?? 0) || 0;

  // Chapa v2 reports amounts in integer minor units (cents)
  const amount = apiVersion === 'v2' && Number.isFinite(rawAmount) ? rawAmount / 100 : rawAmount;
  const charge = apiVersion === 'v2' && Number.isFinite(rawCharge) ? rawCharge / 100 : rawCharge;

  logPaymentDiagnostic('info', {
    operation: 'verifyTransaction',
    apiVersion,
    txRef,
    httpStatus: response.status,
    message: `Verified status=${normalizedStatus}`,
  });

  return {
    status: normalizedStatus, // 'success', 'pending', 'failed', 'cancelled'
    amount,
    charge,
    currency: (txData.currency || 'ETB').toUpperCase(),
    reference: txData.reference || txData.payment_reference || txData.chapa_reference || null,
    txRef: txData.merchant_reference || txData.tx_ref || txRef,
    raw: txData,
  };
};

/**
 * Verify HMAC signature on incoming webhooks from Chapa.
 * @param {string|Buffer} rawBody - Raw body of the request
 * @param {string} signature - Value of x-chapa-signature / chapa-signature header
 * @returns {boolean} True if signature is valid
 */
const verifyWebhookSignature = (rawBody, signature) => {
  if (!rawBody || !signature || typeof signature !== 'string') return false;
  const secret = process.env.CHAPA_WEBHOOK_SECRET || process.env.CHAPA_SECRET_KEY;
  if (!secret) return false;

  const hash = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  const normalizedSig = signature.trim().toLowerCase();
  const hashBuf = Buffer.from(hash, 'utf8');
  const sigBuf = Buffer.from(normalizedSig, 'utf8');

  if (hashBuf.length !== sigBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(hashBuf, sigBuf);
};

module.exports = {
  generateTxRef,
  getChapaConfig,
  initializeTransaction,
  verifyTransaction,
  verifyWebhookSignature,
  extractSafeErrorMessage,
};
