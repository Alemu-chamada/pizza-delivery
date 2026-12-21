const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User.model');
const Admin = require('../models/Admin.model');

/**
 * Service handling Google OAuth 2.0 / OpenID Connect authentication.
 * Enforces customer-only authorization and strict admin account isolation.
 */
class GoogleAuthService {
  /**
   * Instantiate Google OAuth2Client.
   * @returns {OAuth2Client} Configured OAuth2 client
   */
  static getClient() {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
    const callbackUrl = (process.env.GOOGLE_CALLBACK_URL || '').trim()
      || 'http://localhost:5001/api/auth/google/callback';

    return new OAuth2Client(clientId, clientSecret, callbackUrl);
  }

  /**
   * Check if Google OAuth credentials have been configured.
   * @returns {boolean} True if real credentials exist
   */
  static isConfigured() {
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
    const callbackUrl = (process.env.GOOGLE_CALLBACK_URL || '').trim();

    if (!clientId || !clientSecret) return false;
    if (clientId.includes('placeholder') || clientSecret.includes('placeholder')) {
      return false;
    }
    if (callbackUrl && !/^https?:\/\/.+/i.test(callbackUrl)) {
      return false;
    }
    return true;
  }

  /**
   * Generate authorization consent URL with state parameter.
   * @param {string} state - Base64 or random CSRF/redirect state string
   * @returns {string} Google authorization URL
   */
  static getAuthorizationUrl(state) {
    const client = this.getClient();
    return client.generateAuthUrl({
      access_type: 'offline',
      scope: ['openid', 'email', 'profile'],
      state,
      prompt: 'select_account',
    });
  }

  /**
   * Exchange OAuth authorization code for ID token payload.
   * @param {string} code - Google authorization code from callback
   * @returns {Promise<object>} Verified token payload
   */
  static async exchangeCodeForPayload(code) {
    const client = this.getClient();
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const { tokens } = await client.getToken(code);
    if (!tokens || !tokens.id_token) {
      const err = new Error('Google token exchange did not return an id_token.');
      err.statusCode = 401;
      err.code = 'MISSING_ID_TOKEN';
      throw err;
    }
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: clientId,
    });
    return ticket.getPayload();
  }

  /**
   * Directly verify a Google ID token (e.g. from Google Identity Services).
   * @param {string} idToken - Google JWT ID token
   * @returns {Promise<object>} Verified token payload
   */
  static async verifyGoogleIdToken(idToken) {
    const client = this.getClient();
    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const ticket = await client.verifyIdToken({
      idToken,
      audience: clientId,
    });
    return ticket.getPayload();
  }

  /**
   * Process verified Google identity and resolve the matching account (Admin or Customer).
   * - Requires a Google-verified email address (`email_verified === true`).
   * - Authenticates an existing Admin record when verified Google email matches the Admin email,
   *   safely linking `googleId` without creating a duplicate user or promoting a customer.
   * - Rejects unrelated Google accounts when portal === 'admin'.
   *
   * @param {object} payload - Verified Google identity payload
   * @param {object} [options] - Optional context ({ portal: 'admin' | 'customer' })
   * @returns {Promise<Admin|User>} Authenticated Admin or Customer document
   */
  static async processGoogleUser(payload, options = {}) {
    const googleId = payload?.sub;
    const email = payload?.email;
    const name = payload?.name;
    const emailVerified = payload?.email_verified;

    if (!googleId || !email) {
      const err = new Error('Invalid Google account payload: missing user ID or email.');
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = email.toLowerCase().trim();

    // 1. Google Verified Email Check BEFORE any account resolution or linking:
    const isVerifiedEmail = emailVerified === true || emailVerified === 'true';
    if (!isVerifiedEmail) {
      const err = new Error(
        'A verified Google email address is required for authentication.',
      );
      err.statusCode = 400;
      err.code = 'GOOGLE_EMAIL_NOT_VERIFIED';
      throw err;
    }

    // 2. Trusted Admin Record Match (never auto-promote customers or trust frontend claims):
    const adminByEmail = await Admin.findOne({ email: normalizedEmail });
    if (adminByEmail) {
      if (adminByEmail.googleId && adminByEmail.googleId !== googleId) {
        const err = new Error(
          'This Google account does not match the linked administrator identity.',
        );
        err.statusCode = 403;
        err.code = 'GOOGLE_ACCOUNT_MISMATCH';
        throw err;
      }

      if (!adminByEmail.googleId) {
        adminByEmail.googleId = googleId;
        await adminByEmail.save();
      }
      return adminByEmail;
    }

    // Prevent a previously linked admin googleId from signing in if primary email no longer matches
    const adminByGoogleId = await Admin.findOne({ googleId });
    if (adminByGoogleId) {
      const err = new Error(
        'Google account email does not match the registered administrator email.',
      );
      err.statusCode = 403;
      err.code = 'GOOGLE_ACCOUNT_MISMATCH';
      throw err;
    }

    // 3. Reject unrelated Google accounts attempting to log into the Admin Portal:
    if (options.portal === 'admin') {
      const err = new Error(
        'This Google account is not authorized for administrator access.',
      );
      err.statusCode = 403;
      err.code = 'ADMIN_OAUTH_UNAUTHORIZED';
      throw err;
    }

    // 4. Returning Customer by Google ID:
    let user = await User.findOne({ googleId });
    if (user) {
      if (user.isRestricted) {
        const err = new Error('Your account has been restricted. Please contact support.');
        err.statusCode = 403;
        err.code = 'ACCOUNT_RESTRICTED';
        throw err;
      }
      if (!user.isVerified) {
        user.isVerified = true;
        await user.save();
      }
      return user;
    }

    // 5. Safe Account Linking for Existing Password Customer:
    // If a customer registered with this email previously, link their Google ID.
    // Crucial: Existing passwordHash is NEVER overwritten or altered.
    user = await User.findOne({ email: normalizedEmail });
    if (user) {
      if (user.isRestricted) {
        const err = new Error('Your account has been restricted. Please contact support.');
        err.statusCode = 403;
        err.code = 'ACCOUNT_RESTRICTED';
        throw err;
      }
      user.googleId = googleId;
      user.isVerified = true;
      await user.save();
      return user;
    }

    // 6. New Customer Account Creation:
    user = await User.create({
      name: (name || 'Customer').trim(),
      email: normalizedEmail,
      googleId,
      authProvider: 'google',
      role: 'customer',
      isVerified: true,
    });

    return user;
  }
}

module.exports = GoogleAuthService;
