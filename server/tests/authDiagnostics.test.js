const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../src/app');
const Admin = require('../src/models/Admin.model');
const User = require('../src/models/User.model');
const EmailService = require('../src/services/email.service');
const GoogleAuthService = require('../src/services/googleAuth.service');
const { BCRYPT_SALT_ROUNDS, PRIMARY_ADMIN_EMAIL } = require('../src/config/constants');

describe('Regression Tests — Password Reset Email Diagnostics & Google OAuth Hardening', () => {
  let mongoServer;
  const origEnv = {};
  const envKeys = [
    'NODE_ENV',
    'JWT_SECRET',
    'EMAIL_HOST',
    'EMAIL_PORT',
    'EMAIL_USER',
    'EMAIL_PASS',
    'EMAIL_FROM',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_CALLBACK_URL',
    'CLIENT_ORIGIN',
  ];

  beforeAll(async () => {
    envKeys.forEach((k) => {
      origEnv[k] = process.env[k];
    });
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_super_secret_key_at_least_64_characters_long_for_hs256_signing';
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri(), {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 60000,
    });
  }, 120000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (mongoServer) {
      await mongoServer.stop();
    }
    envKeys.forEach((k) => {
      if (origEnv[k] === undefined) delete process.env[k];
      else process.env[k] = origEnv[k];
    });
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await Admin.deleteMany({});
    await User.deleteMany({});
    process.env.NODE_ENV = 'test';
    process.env.EMAIL_HOST = 'smtp-relay.brevo.com';
    process.env.EMAIL_PORT = '587';
    process.env.EMAIL_USER = 'sender@smtp-brevo.com';
    process.env.EMAIL_PASS = 'xsmtpsib_mock_key_value';
    process.env.EMAIL_FROM = 'Manna Crust <orders@mannacrust.test>';
    process.env.GOOGLE_CLIENT_ID = 'test_client_id.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test_client_secret';
    process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5001/api/auth/google/callback';
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
  });

  describe('1. EmailService Configuration, Sender Normalization & OTP Safety', () => {
    it('repairs unbracketed EMAIL_FROM and rejects malformed sender addresses', () => {
      const repaired = EmailService.parseFromAddress('Manna Crust smarttransportserv@gmail.com');
      expect(repaired.valid).toBe(true);
      expect(repaired.address).toBe('smarttransportserv@gmail.com');
      expect(repaired.formatted).toBe('Manna Crust <smarttransportserv@gmail.com>');

      const quoted = EmailService.parseFromAddress('"Manna Crust <orders@mannacrust.test>"');
      expect(quoted.valid).toBe(true);
      expect(quoted.formatted).toBe('Manna Crust <orders@mannacrust.test>');

      const invalid = EmailService.parseFromAddress('Manna Crust not-an-email');
      expect(invalid.valid).toBe(false);
    });

    it('validates EMAIL_HOST, EMAIL_PORT, credentials, and EMAIL_FROM in isConfigured()', () => {
      expect(EmailService.isConfigured()).toBe(true);

      process.env.EMAIL_HOST = '';
      expect(EmailService.isConfigured()).toBe(false);
      process.env.EMAIL_HOST = 'smtp-relay.brevo.com';

      process.env.EMAIL_PORT = 'not-a-port';
      expect(EmailService.isConfigured()).toBe(false);
      process.env.EMAIL_PORT = '587';

      process.env.EMAIL_FROM = 'invalid sender string';
      expect(EmailService.isConfigured()).toBe(false);
      process.env.EMAIL_FROM = 'orders@yourverifieddomain.com';
      expect(EmailService.isConfigured()).toBe(false);
    });

    it('configures TLS options accurately for ports 587 and 465', () => {
      process.env.EMAIL_PORT = '587';
      const t587 = EmailService.getTransporter();
      expect(t587.options.requireTLS).toBe(true);
      expect(t587.options.secure).toBe(false);

      process.env.EMAIL_PORT = '465';
      const t465 = EmailService.getTransporter();
      expect(t465.options.secure).toBe(true);
    });

    it('never logs the OTP verification code even in development mode', async () => {
      process.env.NODE_ENV = 'development';
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      jest.spyOn(EmailService, 'getTransporter').mockReturnValue({
        sendMail: jest.fn().mockResolvedValue({
          messageId: 'msg-1',
          accepted: ['cust@example.com'],
          rejected: [],
        }),
      });

      await EmailService.sendVerificationCodeEmail('cust@example.com', '654321');
      const allLogged = logSpy.mock.calls.map((args) => args.join(' ')).join(' ');
      expect(allLogged).not.toContain('654321');
    });

    it('throws when SMTP relay rejects all recipients', async () => {
      jest.spyOn(EmailService, 'getTransporter').mockReturnValue({
        sendMail: jest.fn().mockResolvedValue({
          messageId: 'msg-rej',
          accepted: [],
          rejected: ['bad@example.com'],
          response: '550 Sender not verified',
        }),
      });

      await expect(
        EmailService.sendPasswordResetCodeEmail('bad@example.com', '123456'),
      ).rejects.toThrow(/rejected recipient/i);
    });

    it('logs safe SMTP diagnostics without leaking OTP or SMTP password on forgot-password error', async () => {
      process.env.NODE_ENV = 'development';
      const passwordHash = await bcrypt.hash('AdminSecret@123', BCRYPT_SALT_ROUNDS);
      await Admin.create({
        name: 'System Admin',
        email: PRIMARY_ADMIN_EMAIL,
        passwordHash,
        role: 'admin',
      });

      const smtpErr = new Error('535 Authentication failed');
      smtpErr.code = 'EAUTH';
      smtpErr.responseCode = 535;
      smtpErr.command = 'AUTH LOGIN';

      jest.spyOn(EmailService, 'getTransporter').mockReturnValue({
        sendMail: jest.fn().mockRejectedValue(smtpErr),
      });
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: PRIMARY_ADMIN_EMAIL });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/If an account exists/i);
      const logged = errSpy.mock.calls.map((args) => args.join(' ')).join(' ');
      expect(logged).toContain('EAUTH');
      expect(logged).toContain('535');
      expect(logged).not.toContain(process.env.EMAIL_PASS);
      expect(logged).not.toMatch(/"code":"\d{6}"/);
    });
  });

  describe('2. Google OAuth Hardening & State/Redirect Security', () => {
    it('trims OAuth credentials and rejects invalid callback URLs in isConfigured()', () => {
      process.env.GOOGLE_CLIENT_ID = '  trimmed_id.apps.googleusercontent.com  ';
      process.env.GOOGLE_CLIENT_SECRET = '  trimmed_secret  ';
      process.env.GOOGLE_CALLBACK_URL = '  http://localhost:5001/api/auth/google/callback  ';
      expect(GoogleAuthService.isConfigured()).toBe(true);

      const url = GoogleAuthService.getAuthorizationUrl('abc');
      const parsed = new URL(url);
      expect(parsed.searchParams.get('client_id')).toBe('trimmed_id.apps.googleusercontent.com');
      expect(parsed.searchParams.get('redirect_uri')).toBe('http://localhost:5001/api/auth/google/callback');

      process.env.GOOGLE_CALLBACK_URL = 'not-a-valid-url';
      expect(GoogleAuthService.isConfigured()).toBe(false);
    });

    it('rejects token exchange cleanly when Google omits id_token', async () => {
      const fakeClient = {
        getToken: jest.fn().mockResolvedValue({ tokens: {} }),
        verifyIdToken: jest.fn(),
      };
      jest.spyOn(GoogleAuthService, 'getClient').mockReturnValue(fakeClient);

      await expect(GoogleAuthService.exchangeCodeForPayload('auth_code'))
        .rejects.toMatchObject({ code: 'MISSING_ID_TOKEN', statusCode: 401 });
    });

    it('blocks protocol-relative open redirects and enforces OAuth state cookie outside test mode', async () => {
      const initRes = await request(app)
        .get('/api/auth/google?from=//evil.example/steal&returnTo=//evil.example/steal');
      expect(initRes.status).toBe(302);
      const authUrl = new URL(initRes.headers.location);
      const stateObj = JSON.parse(Buffer.from(authUrl.searchParams.get('state'), 'base64url').toString('utf8'));
      expect(stateObj.from).toBe('/login');
      expect(stateObj.returnTo).toBe('/dashboard');

      // Enforce state validation when NODE_ENV !== 'test'
      process.env.NODE_ENV = 'development';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const badState = Buffer.from(JSON.stringify({
        nonce: 'expected_nonce',
        from: '/login',
        returnTo: '/admin',
        portal: 'admin',
      })).toString('base64url');

      const cbRes = await request(app)
        .get(`/api/auth/google/callback?code=some_code&state=${badState}`);
      expect(cbRes.status).toBe(302);
      expect(cbRes.headers.location).toBe('http://localhost:5173/login?error=invalid_state');
      expect(warnSpy.mock.calls.join(' ')).toContain('hasStateCookie');
    });
  });
});
