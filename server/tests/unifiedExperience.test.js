const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../src/app');
const User = require('../src/models/User.model');
const Admin = require('../src/models/Admin.model');
const PizzaOption = require('../src/models/PizzaOption.model');
const InventoryItem = require('../src/models/InventoryItem.model');
const Order = require('../src/models/Order.model');
const PaymentAttempt = require('../src/models/PaymentAttempt.model');
const GoogleAuthService = require('../src/services/googleAuth.service');
const paymentService = require('../src/services/payment.service');
const seedAdmin = require('../src/scripts/seedAdmin');
const { BCRYPT_SALT_ROUNDS, PRIMARY_ADMIN_EMAIL } = require('../src/config/constants');

describe('Manna Crust — Unified Customer & Admin Experience Tests', () => {
  let mongoServer;
  let baseOpt;
  let sauceOpt;
  let cheeseOpt;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_super_secret_key_at_least_64_characters_long_for_hs256_signing';
    process.env.JWT_EXPIRY = '7d';
    process.env.GOOGLE_CLIENT_ID = 'test_google_client_id.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test_google_client_secret';

    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri(), {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 60000,
    });
    global.TRANSACTION_AVAILABLE = false;
  }, 120000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await PaymentAttempt.deleteMany({});
    await Order.deleteMany({});
    await InventoryItem.deleteMany({});
    await PizzaOption.deleteMany({});
    await User.deleteMany({});
    await Admin.deleteMany({});

    baseOpt = await PizzaOption.create({
      category: 'base',
      name: 'Hand Tossed',
      basePrice: 180,
      isAvailable: true,
    });
    await InventoryItem.create({
      name: 'Hand Tossed Dough',
      category: 'base',
      currentStock: 40,
      lowStockThreshold: 15,
      unit: 'balls',
      linkedPizzaOption: baseOpt._id,
    });

    sauceOpt = await PizzaOption.create({
      category: 'sauce',
      name: 'Classic Tomato Herb',
      basePrice: 50,
      isAvailable: true,
    });
    await InventoryItem.create({
      name: 'Classic Tomato Sauce',
      category: 'sauce',
      currentStock: 40,
      lowStockThreshold: 15,
      unit: 'ladles',
      linkedPizzaOption: sauceOpt._id,
    });

    cheeseOpt = await PizzaOption.create({
      category: 'cheese',
      name: 'Mozzarella',
      basePrice: 80,
      isAvailable: true,
    });
    await InventoryItem.create({
      name: 'Mozzarella Shreds',
      category: 'cheese',
      currentStock: 40,
      lowStockThreshold: 15,
      unit: 'portions',
      linkedPizzaOption: cheeseOpt._id,
    });
  });

  describe('1. Primary Admin Migration & Unified Authentication', () => {
    it('migrates legacy admin safely without duplicate or password hash loss and normalizes email', async () => {
      const legacyHash = await bcrypt.hash('ExistingAdminPass#99', BCRYPT_SALT_ROUNDS);
      const legacyAdmin = await Admin.create({
        name: 'Original Admin',
        email: 'admin@pizzaapp.dev',
        passwordHash: legacyHash,
        role: 'admin',
      });

      const prevEnvEmail = process.env.ADMIN_EMAIL;
      delete process.env.ADMIN_EMAIL;
      try {
        const migrated = await seedAdmin();
        expect(migrated._id.toString()).toBe(legacyAdmin._id.toString());
        expect(migrated.email).toBe(PRIMARY_ADMIN_EMAIL);
        expect(migrated.passwordHash).toBe(legacyHash);
        expect(await Admin.countDocuments()).toBe(1);

        // Second run is idempotent
        await seedAdmin();
        expect(await Admin.countDocuments()).toBe(1);
      } finally {
        if (prevEnvEmail !== undefined) {
          process.env.ADMIN_EMAIL = prevEnvEmail;
        }
      }
    });

    it('authenticates primary admin via unified /api/auth/login and /api/auth/google without duplicate User', async () => {
      const adminPass = 'PrimaryAdminPass@2026';
      const passwordHash = await bcrypt.hash(adminPass, BCRYPT_SALT_ROUNDS);
      const admin = await Admin.create({
        name: 'Manna Admin',
        email: PRIMARY_ADMIN_EMAIL,
        passwordHash,
        role: 'admin',
      });

      // 1. Email/password through normal customer login endpoint
      const pwRes = await request(app)
        .post('/api/auth/login')
        .send({ email: '  Aliechame07@Gmail.COM ', password: adminPass });

      expect(pwRes.status).toBe(200);
      expect(pwRes.body.data.user.role).toBe('admin');
      expect(pwRes.body.data.user.email).toBe(PRIMARY_ADMIN_EMAIL);

      const pwCookie = pwRes.headers['set-cookie'];
      const meRes = await request(app).get('/api/auth/me').set('Cookie', pwCookie);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.role).toBe('admin');
      expect(meRes.body.data.user.googleLinked).toBe(false);
      expect(meRes.body.data.user.hasPassword).toBe(true);

      // 2. Google login through unified customer login endpoint (no portal: 'admin' flag)
      jest.spyOn(GoogleAuthService, 'verifyGoogleIdToken').mockResolvedValue({
        sub: 'google_primary_admin_sub',
        email: PRIMARY_ADMIN_EMAIL,
        name: 'Alie Chame',
        email_verified: true,
      });

      const gRes = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'valid_admin_google_token' });

      expect(gRes.status).toBe(200);
      expect(gRes.body.data.user.role).toBe('admin');
      expect(gRes.body.data.user.email).toBe(PRIMARY_ADMIN_EMAIL);

      const updatedAdmin = await Admin.findById(admin._id);
      expect(updatedAdmin.googleId).toBe('google_primary_admin_sub');
      expect(updatedAdmin.passwordHash).toBe(passwordHash);
      expect(await User.findOne({ email: PRIMARY_ADMIN_EMAIL })).toBeNull();

      // 3. Unrelated Google account only gets customer role and 403 on admin APIs
      GoogleAuthService.verifyGoogleIdToken.mockResolvedValueOnce({
        sub: 'unrelated_google_sub_999',
        email: 'unrelated.user@gmail.com',
        name: 'Normal Customer',
        email_verified: true,
      });

      const custRes = await request(app)
        .post('/api/auth/google')
        .send({ idToken: 'unrelated_token' });

      expect(custRes.status).toBe(200);
      expect(custRes.body.data.user.role).toBe('customer');

      const custAdminCheck = await request(app)
        .get('/api/admin/dashboard')
        .set('Cookie', custRes.headers['set-cookie']);
      expect(custAdminCheck.status).toBe(403);

      // 4. Unified logout revokes admin cookie immediately
      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', gRes.headers['set-cookie']);
      expect(logoutRes.status).toBe(200);

      const afterLogout = await request(app)
        .get('/api/auth/me')
        .set('Cookie', gRes.headers['set-cookie']);
      expect(afterLogout.status).toBe(401);
    });
  });

  describe('2. Admin Customer Permissions + Ownership Guardrails', () => {
    it('allows admin to place, verify, track, and manage own orders/profile without bypassing ownership', async () => {
      const passwordHash = await bcrypt.hash('StrongPass123!', BCRYPT_SALT_ROUNDS);
      await Admin.create({
        name: 'Unified Admin',
        email: PRIMARY_ADMIN_EMAIL,
        passwordHash,
        role: 'admin',
      });
      const otherCustomer = await User.create({
        name: 'Other Customer',
        email: 'other@customer.dev',
        passwordHash,
        role: 'customer',
        isVerified: true,
      });

      const otherOrder = await Order.create({
        customer: otherCustomer._id,
        items: { base: baseOpt._id, sauce: sauceOpt._id, cheese: cheeseOpt._id, vegetables: [] },
        totalPrice: 310,
        paymentStatus: 'paid',
        isConfirmed: true,
        orderStatus: 'Order Received',
      });

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: PRIMARY_ADMIN_EMAIL, password: 'StrongPass123!' });
      const adminCookie = loginRes.headers['set-cookie'];

      // Admin browses pizza options
      const optsRes = await request(app)
        .get('/api/pizza-options')
        .set('Cookie', adminCookie);
      expect(optsRes.status).toBe(200);
      expect(optsRes.body.data.options.length).toBe(3);

      // Admin places an order via customer checkout API
      jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValue({
        checkoutUrl: 'https://checkout.chapa.co/test-admin-order',
        status: 'success',
      });

      const createRes = await request(app)
        .post('/api/orders/create-order')
        .set('Cookie', adminCookie)
        .send({
          base: baseOpt._id,
          sauce: sauceOpt._id,
          cheese: cheeseOpt._id,
          vegetables: [],
          quantity: 1,
          deliveryDetails: { address: 'Bole, Addis Ababa', phone: '+251911223344' },
        });
      expect(createRes.status).toBe(201);
      const { orderId, txRef } = createRes.body.data;

      // Admin verifies own payment
      jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValue({
        status: 'success',
        txRef,
        amount: 310,
        currency: 'ETB',
        reference: 'CHAPA_ADMIN_REF',
      });

      const verifyRes = await request(app)
        .post('/api/orders/verify-payment')
        .set('Cookie', adminCookie)
        .send({ txRef });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.isConfirmed).toBe(true);

      // Admin sees own order on /my-orders and /orders/:id/status
      const myOrdersRes = await request(app)
        .get('/api/orders/my-orders?confirmedOnly=true')
        .set('Cookie', adminCookie);
      expect(myOrdersRes.status).toBe(200);
      expect(myOrdersRes.body.data.orders).toHaveLength(1);
      expect(myOrdersRes.body.data.orders[0]._id).toBe(orderId);

      // Admin CANNOT view another customer's order via customer-specific /orders/:id/status
      const forbiddenTrack = await request(app)
        .get(`/api/orders/${otherOrder._id}/status`)
        .set('Cookie', adminCookie);
      expect(forbiddenTrack.status).toBe(403);

      // Admin order appears with admin customer name/email in Admin Orders & Payments
      const adminOrdersRes = await request(app)
        .get('/api/admin/orders?search=Unified')
        .set('Cookie', adminCookie);
      expect(adminOrdersRes.status).toBe(200);
      expect(adminOrdersRes.body.data.orders).toHaveLength(1);
      expect(adminOrdersRes.body.data.orders[0].customer.email).toBe(PRIMARY_ADMIN_EMAIL);

      const adminPaymentsRes = await request(app)
        .get('/api/admin/payments')
        .set('Cookie', adminCookie);
      expect(adminPaymentsRes.status).toBe(200);
      expect(adminPaymentsRes.body.data.payments[0].customer.email).toBe(PRIMARY_ADMIN_EMAIL);

      // Admin updates own profile via shared /api/auth/profile
      const profRes = await request(app)
        .patch('/api/auth/profile')
        .set('Cookie', adminCookie)
        .send({ name: 'Chef Alemu' });
      expect(profRes.status).toBe(200);
      expect(profRes.body.data.user.name).toBe('Chef Alemu');
    });
  });

  describe('3. Inventory History, Customer Restriction, Notifications & Settings', () => {
    it('tracks inventory adjustment history, restricts customer sessions, persists notification read state, and manages Google link/sessions', async () => {
      const passwordHash = await bcrypt.hash('StrongPass123!', BCRYPT_SALT_ROUNDS);
      await Admin.create({
        name: 'Ops Admin',
        email: PRIMARY_ADMIN_EMAIL,
        passwordHash,
        googleId: 'linked_admin_sub',
        role: 'admin',
      });
      const cust = await User.create({
        name: 'Customer One',
        email: 'cust1@example.com',
        passwordHash,
        role: 'customer',
        isVerified: true,
      });

      const admLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: PRIMARY_ADMIN_EMAIL, password: 'StrongPass123!' });
      const adminCookie = admLogin.headers['set-cookie'];

      const custLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'cust1@example.com', password: 'StrongPass123!' });
      const custCookie = custLogin.headers['set-cookie'];

      // 1. Inventory adjustment history
      const inv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
      const invRes = await request(app)
        .patch(`/api/admin/inventory/${inv._id}`)
        .set('Cookie', adminCookie)
        .send({ addStock: 10, reason: 'Morning restock' });
      expect(invRes.status).toBe(200);
      expect(invRes.body.data.item.currentStock).toBe(50);
      expect(invRes.body.data.item.adjustmentHistory).toHaveLength(1);
      expect(invRes.body.data.item.adjustmentHistory[0].delta).toBe(10);
      expect(invRes.body.data.item.adjustmentHistory[0].reason).toBe('Morning restock');

      // 2. Customer restriction revokes active session and blocks login
      const restrictRes = await request(app)
        .patch(`/api/admin/customers/${cust._id}/restriction`)
        .set('Cookie', adminCookie)
        .send({ isRestricted: true, reason: 'Abuse' });
      expect(restrictRes.status).toBe(200);
      expect(restrictRes.body.data.customer.isRestricted).toBe(true);

      const blockedMe = await request(app).get('/api/auth/me').set('Cookie', custCookie);
      expect(blockedMe.status).toBe(403);

      const blockedLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'cust1@example.com', password: 'StrongPass123!' });
      expect(blockedLogin.status).toBe(403);

      // Lift restriction
      const liftRes = await request(app)
        .patch(`/api/admin/customers/${cust._id}/restriction`)
        .set('Cookie', adminCookie)
        .send({ isRestricted: false });
      expect(liftRes.status).toBe(200);

      const restoredLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'cust1@example.com', password: 'StrongPass123!' });
      expect(restoredLogin.status).toBe(200);

      // 3. Notifications read/unread persistence
      const notifRes = await request(app)
        .get('/api/admin/notifications')
        .set('Cookie', adminCookie);
      expect(notifRes.status).toBe(200);
      expect(notifRes.body.data.notifications.length).toBeGreaterThan(0);
      const firstId = notifRes.body.data.notifications[0].id;

      const markOne = await request(app)
        .patch(`/api/admin/notifications/${encodeURIComponent(firstId)}/read`)
        .set('Cookie', adminCookie)
        .send({ read: true });
      expect(markOne.status).toBe(200);

      const notifAfter = await request(app)
        .get('/api/admin/notifications')
        .set('Cookie', adminCookie);
      const updatedNotif = notifAfter.body.data.notifications.find((n) => n.id === firstId);
      expect(updatedNotif.read).toBe(true);

      // 4. Session revocation & Google unlink
      const revokeRes = await request(app)
        .post('/api/admin/revoke-sessions')
        .set('Cookie', adminCookie);
      expect(revokeRes.status).toBe(200);
      const freshAdminCookie = revokeRes.headers['set-cookie'];

      // Old admin cookie is now revoked
      const oldAdminMe = await request(app).get('/api/auth/me').set('Cookie', adminCookie);
      expect(oldAdminMe.status).toBe(401);

      // New admin cookie works and can unlink Google
      const unlinkRes = await request(app)
        .delete('/api/admin/google-link')
        .set('Cookie', freshAdminCookie);
      expect(unlinkRes.status).toBe(200);
      expect(unlinkRes.body.data.googleLinked).toBe(false);
    });
  });
});
