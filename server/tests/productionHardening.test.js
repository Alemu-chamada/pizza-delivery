const crypto = require('crypto');
const jwt = require('jsonwebtoken');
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
const paymentService = require('../src/services/payment.service');
const { checkLowStockAndAlert } = require('../src/jobs/lowStockCheck');
const EmailService = require('../src/services/email.service');

describe('Production Hardening Integration Tests', () => {
  let mongoServer;
  let customerCookie;
  let customerUser;
  let adminCookie;
  let baseOpt;
  let sauceOpt;
  let cheeseOpt;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_super_secret_key_at_least_64_characters_long_for_hs256_signing';
    process.env.JWT_EXPIRY = '7d';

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
    delete process.env.CHAPA_WEBHOOK_SECRET;
    await Order.deleteMany({});
    await InventoryItem.deleteMany({});
    await PizzaOption.deleteMany({});
    await User.deleteMany({});
    await Admin.deleteMany({});

    const passwordHash = await bcrypt.hash('StrongPass123!', 10);
    customerUser = await User.create({
      name: 'Abebe Bikila',
      email: 'abebe@customer.dev',
      passwordHash,
      role: 'customer',
      isVerified: true,
    });

    await Admin.create({
      name: 'Ops Admin',
      email: 'ops@pizzaapp.dev',
      passwordHash,
      role: 'admin',
    });

    const custLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'abebe@customer.dev', password: 'StrongPass123!' });
    customerCookie = custLogin.headers['set-cookie'];

    const admLogin = await request(app)
      .post('/api/auth/admin-login')
      .send({ email: 'ops@pizzaapp.dev', password: 'StrongPass123!' });
    adminCookie = admLogin.headers['set-cookie'];

    baseOpt = await PizzaOption.create({
      category: 'base',
      name: 'Thin Crust',
      basePrice: 150,
      isAvailable: true,
    });
    await InventoryItem.create({
      name: 'Thin Crust',
      category: 'base',
      currentStock: 10,
      lowStockThreshold: 5,
      linkedPizzaOption: baseOpt._id,
    });

    sauceOpt = await PizzaOption.create({
      category: 'sauce',
      name: 'Tomato Herb',
      basePrice: 50,
      isAvailable: true,
    });
    await InventoryItem.create({
      name: 'Tomato Herb',
      category: 'sauce',
      currentStock: 10,
      lowStockThreshold: 5,
      linkedPizzaOption: sauceOpt._id,
    });

    cheeseOpt = await PizzaOption.create({
      category: 'cheese',
      name: 'Mozzarella',
      basePrice: 80,
      isAvailable: true,
    });
    await InventoryItem.create({
      name: 'Mozzarella',
      category: 'cheese',
      currentStock: 10,
      lowStockThreshold: 5,
      linkedPizzaOption: cheeseOpt._id,
    });
  });

  describe('1. JWT Revocation & Auth Hardening', () => {
    it('revokes previously issued JWT immediately upon logout via tokenVersion', async () => {
      const beforeLogout = await request(app)
        .get('/api/auth/me')
        .set('Cookie', customerCookie);
      expect(beforeLogout.status).toBe(200);

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', customerCookie);
      expect(logoutRes.status).toBe(200);

      // Replaying the old cookie after logout must fail with 401
      const afterLogout = await request(app)
        .get('/api/auth/me')
        .set('Cookie', customerCookie);
      expect(afterLogout.status).toBe(401);
      expect(afterLogout.body.message).toMatch(/revoked/i);
    });

    it('issues a session cookie by default, persistent cookie only with rememberMe, and rejects stale session versions', async () => {
      const sessionLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'abebe@customer.dev', password: 'StrongPass123!' });
      expect(sessionLogin.status).toBe(200);
      expect(sessionLogin.headers['cache-control']).toMatch(/no-store/i);
      const sessionCookieHeader = sessionLogin.headers['set-cookie'][0];
      expect(sessionCookieHeader).not.toMatch(/Max-Age=/i);

      const rememberLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'abebe@customer.dev', password: 'StrongPass123!', rememberMe: true });
      expect(rememberLogin.status).toBe(200);
      expect(rememberLogin.headers['set-cookie'][0]).toMatch(/Max-Age=604800/i);

      // Legacy cookie signed without AUTH_SESSION_VERSION (sv) must be rejected & cleared
      const legacyToken = jwt.sign(
        { id: customerUser._id, role: 'customer', tokenVersion: 0 },
        process.env.JWT_SECRET,
        { expiresIn: '7d' },
      );
      const staleRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [`token=${legacyToken}`]);
      expect(staleRes.status).toBe(401);
      expect(staleRes.headers['set-cookie']).toBeDefined();
    });
  });

  describe('2. Webhook Signature Verification & Multi-Quantity Orders', () => {
    it('enforces HMAC signature on Chapa webhook when CHAPA_WEBHOOK_SECRET is configured', async () => {
      process.env.CHAPA_WEBHOOK_SECRET = 'whsec_test_secret_123';

      const order = await Order.create({
        customer: customerUser._id,
        items: { base: baseOpt._id, sauce: sauceOpt._id, cheese: cheeseOpt._id, vegetables: [] },
        totalPrice: 560,
        quantity: 2,
        currency: 'ETB',
        paymentStatus: 'pending',
        txRef: 'tx-hmac-test-001',
      });

      const verifySpy = jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValue({
        status: 'success',
        amount: 560,
        currency: 'ETB',
        reference: 'CHAPA_HMAC_REF',
        txRef: 'tx-hmac-test-001',
      });

      // Missing signature -> 401
      const missingRes = await request(app)
        .post('/api/orders/chapa/webhook')
        .send({ tx_ref: 'tx-hmac-test-001' });
      expect(missingRes.status).toBe(401);

      // Wrong length signature -> 401 (no RangeError)
      const badLenRes = await request(app)
        .post('/api/orders/chapa/webhook')
        .set('x-chapa-signature', 'short')
        .send({ tx_ref: 'tx-hmac-test-001' });
      expect(badLenRes.status).toBe(401);

      // Valid HMAC signature -> 200 and decrements stock by quantity=2
      const payload = JSON.stringify({ tx_ref: 'tx-hmac-test-001' });
      const validSig = crypto
        .createHmac('sha256', process.env.CHAPA_WEBHOOK_SECRET)
        .update(payload)
        .digest('hex');

      const validRes = await request(app)
        .post('/api/orders/chapa/webhook')
        .set('Content-Type', 'application/json')
        .set('x-chapa-signature', validSig)
        .send(payload);
      expect(validRes.status).toBe(200);
      expect(validRes.body.status).toBe('success');

      const updatedBaseInv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
      expect(updatedBaseInv.currentStock).toBe(8);

      const updatedOrder = await Order.findById(order._id);
      expect(updatedOrder.paymentStatus).toBe('paid');
      verifySpy.mockRestore();
    });

    it('computes totalPrice * quantity and stores deliveryDetails on createOrder', async () => {
      const initSpy = jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValue({
        checkoutUrl: 'https://checkout.chapa.co/test-session',
        status: 'success',
      });

      const res = await request(app)
        .post('/api/orders/create-order')
        .set('Cookie', customerCookie)
        .send({
          base: baseOpt._id,
          sauce: sauceOpt._id,
          cheese: cheeseOpt._id,
          vegetables: [],
          quantity: 3,
          deliveryDetails: {
            address: 'Bole Road, Addis Ababa',
            phone: '+251911000000',
            notes: 'Call on arrival',
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.data.amount).toBe(840); // (150 + 50 + 80) * 3

      const saved = await Order.findById(res.body.data.orderId);
      expect(saved.quantity).toBe(3);
      expect(saved.deliveryDetails.address).toBe('Bole Road, Addis Ababa');
      expect(saved.deliveryDetails.phone).toBe('+251911000000');
      initSpy.mockRestore();
    });
  });

  describe('3. Admin Order Guardrails, Option CRUD & Pagination', () => {
    it('prevents advancing unpaid orders and backwards status transitions', async () => {
      const unpaidOrder = await Order.create({
        customer: customerUser._id,
        items: { base: baseOpt._id, sauce: sauceOpt._id, cheese: cheeseOpt._id, vegetables: [] },
        totalPrice: 280,
        paymentStatus: 'pending',
        orderStatus: 'Order Received',
      });

      const unpaidRes = await request(app)
        .patch(`/api/admin/orders/${unpaidOrder._id}/status`)
        .set('Cookie', adminCookie)
        .send({ orderStatus: 'In Kitchen' });
      expect(unpaidRes.status).toBe(409);

      unpaidOrder.paymentStatus = 'paid';
      unpaidOrder.orderStatus = 'Sent to Delivery';
      await unpaidOrder.save();

      const backwardsRes = await request(app)
        .patch(`/api/admin/orders/${unpaidOrder._id}/status`)
        .set('Cookie', adminCookie)
        .send({ orderStatus: 'In Kitchen' });
      expect(backwardsRes.status).toBe(400);
    });

    it('supports admin PizzaOption CRUD and inventory threshold updates', async () => {
      const createRes = await request(app)
        .post('/api/admin/options')
        .set('Cookie', adminCookie)
        .send({
          category: 'vegetable',
          name: 'Truffle Mushrooms',
          description: 'Roasted wild mushrooms',
          basePrice: 95,
          currentStock: 30,
          lowStockThreshold: 10,
        });

      expect(createRes.status).toBe(201);
      const optionId = createRes.body.data.option._id;

      const patchRes = await request(app)
        .patch(`/api/admin/options/${optionId}`)
        .set('Cookie', adminCookie)
        .send({ isAvailable: false, basePrice: 110 });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.option.isAvailable).toBe(false);
      expect(patchRes.body.data.option.basePrice).toBe(110);

      const listRes = await request(app)
        .get('/api/admin/options')
        .set('Cookie', adminCookie);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.options.some((o) => o._id === optionId)).toBe(true);

      const delRes = await request(app)
        .delete(`/api/admin/options/${optionId}`)
        .set('Cookie', adminCookie);
      expect(delRes.status).toBe(200);
    });

    it('respects low-stock alert cooldown to avoid duplicate spam emails', async () => {
      await InventoryItem.updateOne(
        { linkedPizzaOption: baseOpt._id },
        { $set: { currentStock: 2, lowStockThreshold: 5 } },
      );

      const emailSpy = jest.spyOn(EmailService, 'sendLowStockAlert').mockResolvedValue({});

      const first = await checkLowStockAndAlert();
      expect(first.alerted).toBe(true);
      expect(emailSpy).toHaveBeenCalledTimes(1);

      const second = await checkLowStockAndAlert();
      expect(second.alerted).toBe(false);
      expect(emailSpy).toHaveBeenCalledTimes(1);

      emailSpy.mockRestore();
    });

    it('exposes DB-backed health status at GET /health', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.database).toBe('connected');
    });
  });
});
