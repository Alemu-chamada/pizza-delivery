const request = require('supertest');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../src/app');
const User = require('../src/models/User.model');
const Admin = require('../src/models/Admin.model');
const PizzaOption = require('../src/models/PizzaOption.model');
const InventoryItem = require('../src/models/InventoryItem.model');
const Order = require('../src/models/Order.model');
const PaymentAttempt = require('../src/models/PaymentAttempt.model');

describe('Manna Crust — Admin Dashboard, Customers, Payments & Settings Tests', () => {
  let mongoServer;
  let adminCookie;
  let customerCookie;
  let customerUser;
  let baseOpt;
  let sauceOpt;
  let cheeseOpt;
  let baseInv;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_super_secret_key_at_least_64_characters_long_for_hs256_signing';
    process.env.JWT_EXPIRY = '7d';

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
  });

  beforeEach(async () => {
    await PaymentAttempt.deleteMany({});
    await Order.deleteMany({});
    await InventoryItem.deleteMany({});
    await PizzaOption.deleteMany({});
    await User.deleteMany({});
    await Admin.deleteMany({});

    const passwordHash = await bcrypt.hash('SecretPass123!', 10);
    await Admin.create({
      name: 'Head Chef Admin',
      email: 'chef@mannacrust.test',
      passwordHash,
      role: 'admin',
    });

    customerUser = await User.create({
      name: 'Hanna Bekele',
      email: 'hanna@mannacrust.test',
      passwordHash,
      role: 'customer',
      isVerified: true,
    });

    const admRes = await request(app)
      .post('/api/auth/admin-login')
      .send({ email: 'chef@mannacrust.test', password: 'SecretPass123!' });
    adminCookie = admRes.headers['set-cookie'];

    const custRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'hanna@mannacrust.test', password: 'SecretPass123!' });
    customerCookie = custRes.headers['set-cookie'];

    baseOpt = await PizzaOption.create({
      category: 'base', name: 'Hand Tossed', basePrice: 180, isAvailable: true,
    });
    sauceOpt = await PizzaOption.create({
      category: 'sauce', name: 'Classic Tomato Herb', basePrice: 50, isAvailable: true,
    });
    cheeseOpt = await PizzaOption.create({
      category: 'cheese', name: 'Mozzarella', basePrice: 80, isAvailable: true,
    });

    baseInv = await InventoryItem.create({
      name: 'Hand Tossed Dough',
      category: 'base',
      currentStock: 8, // Below threshold 20 -> low stock
      lowStockThreshold: 20,
      unit: 'dough balls',
      linkedPizzaOption: baseOpt._id,
    });

    const paidOrder = await Order.create({
      customer: customerUser._id,
      items: { base: baseOpt._id, sauce: sauceOpt._id, cheese: cheeseOpt._id, vegetables: [] },
      totalPrice: 310,
      paymentStatus: 'paid',
      isConfirmed: true,
      orderStatus: 'Order Received',
      txRef: 'mc-paid-001',
      paymentReference: 'CHAPA_OK_001',
      paidAt: new Date(),
    });
    await PaymentAttempt.create({
      txRef: 'mc-paid-001',
      providerReference: 'CHAPA_OK_001',
      order: paidOrder._id,
      customer: customerUser._id,
      amount: 310,
      status: 'paid',
      verificationState: 'verified',
      verifiedAt: new Date(),
    });

    const failedOrder = await Order.create({
      customer: customerUser._id,
      items: { base: baseOpt._id, sauce: sauceOpt._id, cheese: cheeseOpt._id, vegetables: [] },
      totalPrice: 999,
      paymentStatus: 'failed',
      isConfirmed: false,
      orderStatus: 'Awaiting Payment',
      txRef: 'mc-fail-002',
    });
    await PaymentAttempt.create({
      txRef: 'mc-fail-002',
      order: failedOrder._id,
      customer: customerUser._id,
      amount: 999,
      status: 'failed',
      verificationState: 'failed',
      failureReason: 'Insufficient funds',
    });

    const pendingOrder = await Order.create({
      customer: customerUser._id,
      items: { base: baseOpt._id, sauce: sauceOpt._id, cheese: cheeseOpt._id, vegetables: [] },
      totalPrice: 500,
      paymentStatus: 'pending',
      isConfirmed: false,
      orderStatus: 'Awaiting Payment',
      txRef: 'mc-pend-003',
    });
    await PaymentAttempt.create({
      txRef: 'mc-pend-003',
      order: pendingOrder._id,
      customer: customerUser._id,
      amount: 500,
      status: 'pending',
      verificationState: 'pending',
    });
  });

  it('rejects unauthenticated and customer requests across all new admin endpoints', async () => {
    const endpoints = [
      ['get', '/api/admin/dashboard'],
      ['get', '/api/admin/customers'],
      ['get', `/api/admin/customers/${customerUser._id}`],
      ['get', '/api/admin/payments'],
      ['get', '/api/admin/profile'],
      ['patch', '/api/admin/profile'],
      ['patch', '/api/admin/password'],
    ];

    /* eslint-disable no-await-in-loop */
    for (let i = 0; i < endpoints.length; i += 1) {
      const [method, url] = endpoints[i];
      const unauth = await request(app)[method](url);
      expect(unauth.status).toBe(401);

      const cust = await request(app)[method](url).set('Cookie', customerCookie);
      expect(cust.status).toBe(403);
    }
    /* eslint-enable no-await-in-loop */
  });

  it('returns verified-only dashboard summary, analytics, low-stock alerts, and notifications', async () => {
    const res = await request(app)
      .get('/api/admin/dashboard')
      .set('Cookie', adminCookie);

    expect(res.status).toBe(200);
    expect(res.body.data.summary.totalOrders).toBe(1); // Only the 1 paid order!
    expect(res.body.data.summary.totalRevenue).toBe(310); // Must NOT include 999 failed or 500 pending!
    expect(res.body.data.summary.totalCustomers).toBe(1);
    expect(res.body.data.summary.lowStockCount).toBe(1);
    expect(res.body.data.recentActivity.recentOrders).toHaveLength(1);
    expect(res.body.data.recentActivity.lowStockItems).toHaveLength(1);
    expect(res.body.data.analytics.popularOptions.length).toBeGreaterThan(0);
    expect(res.body.data.notifications.some((n) => n.type === 'low_stock')).toBe(true);
    expect(res.body.data.notifications.some((n) => n.type === 'failed_payment')).toBe(true);
  });

  it('excludes pending and failed payment attempts from GET /api/admin/orders and supports search', async () => {
    const res = await request(app)
      .get('/api/admin/orders')
      .set('Cookie', adminCookie);

    expect(res.status).toBe(200);
    expect(res.body.data.orders).toHaveLength(1);
    expect(res.body.data.orders[0].txRef).toBe('mc-paid-001');

    const searchRes = await request(app)
      .get('/api/admin/orders?search=hanna')
      .set('Cookie', adminCookie);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.orders).toHaveLength(1);
  });

  it('supports inventory addStock additions and threshold updates', async () => {
    const res = await request(app)
      .patch(`/api/admin/inventory/${baseInv._id}`)
      .set('Cookie', adminCookie)
      .send({ addStock: 15, lowStockThreshold: 12 });

    expect(res.status).toBe(200);
    expect(res.body.data.item.currentStock).toBe(23); // 8 + 15
    expect(res.body.data.item.lowStockThreshold).toBe(12);
    expect(res.body.data.item.isLowStock).toBe(false);
  });

  it('returns safe customer directory and order history without exposing sensitive fields', async () => {
    const listRes = await request(app)
      .get('/api/admin/customers?search=hanna')
      .set('Cookie', adminCookie);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.customers).toHaveLength(1);
    const cust = listRes.body.data.customers[0];
    expect(cust.totalOrders).toBe(1);
    expect(cust.totalSpent).toBe(310);
    expect(cust.passwordHash).toBeUndefined();
    expect(cust.verificationToken).toBeUndefined();

    const detailRes = await request(app)
      .get(`/api/admin/customers/${customerUser._id}`)
      .set('Cookie', adminCookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.orders).toHaveLength(1);
    expect(detailRes.body.data.paymentAttempts).toHaveLength(3);
  });

  it('lists payments with status filters and computes verifiedRevenue strictly from paid payments', async () => {
    const allRes = await request(app)
      .get('/api/admin/payments')
      .set('Cookie', adminCookie);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.payments).toHaveLength(3);
    expect(allRes.body.data.summary.verifiedRevenue).toBe(310);
    expect(allRes.body.data.summary.successfulCount).toBe(1);
    expect(allRes.body.data.summary.pendingCount).toBe(1);
    expect(allRes.body.data.summary.failedCount).toBe(1);

    const failedRes = await request(app)
      .get('/api/admin/payments?status=failed')
      .set('Cookie', adminCookie);
    expect(failedRes.status).toBe(200);
    expect(failedRes.body.data.payments).toHaveLength(1);
    expect(failedRes.body.data.payments[0].txRef).toBe('mc-fail-002');
  });

  it('allows admin to update profile preferences and change password', async () => {
    const profRes = await request(app)
      .patch('/api/admin/profile')
      .set('Cookie', adminCookie)
      .send({
        name: 'Executive Chef',
        notificationPreferences: { lowStockAlerts: false },
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.profile.name).toBe('Executive Chef');
    expect(profRes.body.data.profile.notificationPreferences.lowStockAlerts).toBe(false);

    const pwdRes = await request(app)
      .patch('/api/admin/password')
      .set('Cookie', adminCookie)
      .send({
        currentPassword: 'SecretPass123!',
        newPassword: 'NewStrongPassword456!',
      });
    expect(pwdRes.status).toBe(200);

    const loginNew = await request(app)
      .post('/api/auth/admin-login')
      .send({ email: 'chef@mannacrust.test', password: 'NewStrongPassword456!' });
    expect(loginNew.status).toBe(200);
  });
});
