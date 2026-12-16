const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const app = require('../src/app');
const User = require('../src/models/User.model');
const PizzaOption = require('../src/models/PizzaOption.model');
const InventoryItem = require('../src/models/InventoryItem.model');
const Order = require('../src/models/Order.model');
const PaymentAttempt = require('../src/models/PaymentAttempt.model');
const paymentService = require('../src/services/payment.service');

describe('Manna Crust — Chapa Payment Lifecycle & Integrity Regression Tests', () => {
  let replSet;
  let customerCookie;
  let customerUser;
  let otherCustomerCookie;
  let adminCookie;
  let baseOpt;
  let sauceOpt;
  let cheeseOpt;
  let vegOpt;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test_super_secret_key_at_least_64_characters_long_for_hs256_signing';
    process.env.JWT_EXPIRY = '7d';
    process.env.CHAPA_SECRET_KEY = 'CHASECK_TEST-mock_secret_key_for_testing_123';
    process.env.CHAPA_BASE_URL = 'https://api.chapa.co/v1';

    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri(), {
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 60000,
    });
    const topologyType = mongoose.connection.client.topology.description.type;
    global.TRANSACTION_AVAILABLE = Boolean(topologyType && topologyType.includes('ReplicaSet'));
  }, 120000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (replSet) {
      await replSet.stop();
    }
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    process.env.CHAPA_SECRET_KEY = 'CHASECK_TEST-mock_secret_key_for_testing_123';
    process.env.CHAPA_BASE_URL = 'https://api.chapa.co/v1';

    await PaymentAttempt.deleteMany({});
    await Order.deleteMany({});
    await InventoryItem.deleteMany({});
    await PizzaOption.deleteMany({});
    await User.deleteMany({});
    const Admin = require('../src/models/Admin.model');
    await Admin.deleteMany({});

    const passwordHash = await bcrypt.hash('CustomerPass123!', 10);
    customerUser = await User.create({
      name: 'Abebe Kebede',
      email: 'abebe@mannacrust.test',
      passwordHash,
      role: 'customer',
      isVerified: true,
    });

    await User.create({
      name: 'Sara Tesfaye',
      email: 'sara@mannacrust.test',
      passwordHash,
      role: 'customer',
      isVerified: true,
    });

    await Admin.create({
      name: 'Manna Admin',
      email: 'admin@mannacrust.test',
      passwordHash,
      role: 'admin',
    });

    const loginRes1 = await request(app)
      .post('/api/auth/login')
      .send({ email: 'abebe@mannacrust.test', password: 'CustomerPass123!' });
    customerCookie = loginRes1.headers['set-cookie'];

    const loginRes2 = await request(app)
      .post('/api/auth/login')
      .send({ email: 'sara@mannacrust.test', password: 'CustomerPass123!' });
    otherCustomerCookie = loginRes2.headers['set-cookie'];

    const adminLoginRes = await request(app)
      .post('/api/auth/admin-login')
      .send({ email: 'admin@mannacrust.test', password: 'CustomerPass123!' });
    adminCookie = adminLoginRes.headers['set-cookie'];

    baseOpt = await PizzaOption.create({
      category: 'base',
      name: 'Thin Crust',
      basePrice: 150,
      isAvailable: true,
    });
    sauceOpt = await PizzaOption.create({
      category: 'sauce',
      name: 'Classic Tomato Herb',
      basePrice: 50,
      isAvailable: true,
    });
    cheeseOpt = await PizzaOption.create({
      category: 'cheese',
      name: 'Mozzarella',
      basePrice: 80,
      isAvailable: true,
    });
    vegOpt = await PizzaOption.create({
      category: 'vegetable',
      name: 'Black Olives',
      basePrice: 60,
      isAvailable: true,
    });

    await InventoryItem.insertMany([
      {
        name: baseOpt.name, category: 'base', currentStock: 20, lowStockThreshold: 5, linkedPizzaOption: baseOpt._id,
      },
      {
        name: sauceOpt.name, category: 'sauce', currentStock: 20, lowStockThreshold: 5, linkedPizzaOption: sauceOpt._id,
      },
      {
        name: cheeseOpt.name, category: 'cheese', currentStock: 20, lowStockThreshold: 5, linkedPizzaOption: cheeseOpt._id,
      },
      {
        name: vegOpt.name, category: 'vegetable', currentStock: 20, lowStockThreshold: 5, linkedPizzaOption: vegOpt._id,
      },
    ]);
  });

  const createPayload = () => ({
    base: baseOpt._id,
    sauce: sauceOpt._id,
    cheese: cheeseOpt._id,
    vegetables: [vegOpt._id],
    quantity: 2,
    deliveryDetails: {
      address: 'Bole Medhanialem, Addis Ababa',
      phone: '+251911223344',
      notes: 'Call on arrival',
    },
  });

  it('1. Chapa v1 & v2 initialization success creates pending PaymentAttempt and unconfirmed Order', async () => {
    // Test v2 payload & minor units (680 ETB -> 68000 cents)
    process.env.CHAPA_SECRET_KEY = 'CHAPA_TEST_mock_v2_key_12345';
    process.env.CHAPA_BASE_URL = 'https://api.chapa.global/v2';

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'success',
        data: {
          checkout_url: 'https://checkout.chapa.co/v2/mock-session',
          reference: 'CHAPA_V2_REF_1',
        },
      }),
    });

    const res = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());

    expect(res.status).toBe(201);
    expect(res.body.data.checkoutUrl).toBe('https://checkout.chapa.co/v2/mock-session');
    expect(res.body.data.amount).toBe(680); // (150+50+80+60) * 2
    expect(res.body.data.isConfirmed).toBe(false);

    const [calledUrl, calledOpts] = fetchSpy.mock.calls[0];
    expect(calledUrl).toBe('https://api.chapa.global/v2/payments/hosted');
    const bodySent = JSON.parse(calledOpts.body);
    expect(bodySent.amount).toBe(68000); // Minor units in v2
    expect(bodySent.currency).toBe('ETB');
    expect(bodySent.merchant_reference).toBe(res.body.data.txRef);
    expect(calledOpts.headers['Idempotency-Key']).toBe(res.body.data.txRef);

    const order = await Order.findById(res.body.data.orderId);
    expect(order.isConfirmed).toBe(false);
    expect(order.orderStatus).toBe('Awaiting Payment');
    expect(order.paymentStatus).toBe('pending');

    const attempt = await PaymentAttempt.findOne({ txRef: res.body.data.txRef });
    expect(attempt).toBeDefined();
    expect(attempt.apiVersion).toBe('v2');
    expect(attempt.providerReference).toBe('CHAPA_V2_REF_1');
    expect(attempt.status).toBe('pending');
  });

  it('2. Chapa initialization failure records failed PaymentAttempt and creates NO Order', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockRejectedValueOnce(new Error('Chapa 401 unauthorized'));

    const res = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());

    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);

    const ordersCount = await Order.countDocuments();
    expect(ordersCount).toBe(0);

    const failedAttempt = await PaymentAttempt.findOne({});
    expect(failedAttempt).toBeDefined();
    expect(failedAttempt.status).toBe('failed');
    expect(failedAttempt.failureReason).toMatch(/401/i);
  });

  it('3. Successful server-side verification confirms exactly one order, decrements inventory once, and surfaces in my-orders & admin', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/test-ok',
      status: 'success',
      apiVersion: 'v1',
    });

    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());

    const { txRef, orderId } = createRes.body.data;

    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'success',
      amount: 680,
      currency: 'ETB',
      reference: 'CHAPA_REF_SUCCESS',
      txRef,
    });

    const verifyRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.isConfirmed).toBe(true);
    expect(verifyRes.body.data.orderStatus).toBe('Order Received');
    expect(verifyRes.body.data.paymentStatus).toBe('paid');

    const confirmedOrder = await Order.findById(orderId);
    expect(confirmedOrder.isConfirmed).toBe(true);
    expect(confirmedOrder.inventoryDeducted).toBe(true);
    expect(confirmedOrder.paymentReference).toBe('CHAPA_REF_SUCCESS');

    const baseInv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
    expect(baseInv.currentStock).toBe(18); // 20 - 2

    const myOrdersRes = await request(app)
      .get('/api/orders/my-orders?confirmedOnly=true')
      .set('Cookie', customerCookie);
    expect(myOrdersRes.body.data.orders).toHaveLength(1);

    const adminOrdersRes = await request(app)
      .get('/api/admin/orders')
      .set('Cookie', adminCookie);
    expect(adminOrdersRes.body.data.orders).toHaveLength(1);
  });

  it('4 & 5. Failed or cancelled payment does NOT confirm order, decrement stock, or appear in my-orders / admin orders', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/test-fail',
      status: 'success',
      apiVersion: 'v1',
    });

    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { txRef, orderId } = createRes.body.data;

    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'cancelled',
      amount: 680,
      currency: 'ETB',
      reference: null,
      txRef,
    });

    const verifyRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });

    expect(verifyRes.status).toBe(400);
    expect(verifyRes.body.data.code).toBe('PAYMENT_CANCELLED');

    const order = await Order.findById(orderId);
    expect(order.isConfirmed).toBe(false);
    expect(order.orderStatus).toBe('Awaiting Payment');
    expect(order.paymentStatus).toBe('failed');
    expect(order.inventoryDeducted).toBe(false);

    const attempt = await PaymentAttempt.findOne({ txRef });
    expect(attempt.status).toBe('cancelled');

    const baseInv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
    expect(baseInv.currentStock).toBe(20);

    const myOrdersRes = await request(app).get('/api/orders/my-orders').set('Cookie', customerCookie);
    expect(myOrdersRes.body.data.orders).toHaveLength(0);

    const adminOrdersRes = await request(app).get('/api/admin/orders').set('Cookie', adminCookie);
    expect(adminOrdersRes.body.data.orders).toHaveLength(0);
  });

  it('6. Pending payment keeps order pending, does NOT report failure, and does NOT decrement stock', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/test-pending',
      status: 'success',
      apiVersion: 'v1',
    });

    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { txRef, orderId } = createRes.body.data;

    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'pending',
      amount: 680,
      currency: 'ETB',
      txRef,
    });

    const verifyRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.pending).toBe(true);
    expect(verifyRes.body.data.isConfirmed).toBe(false);

    const order = await Order.findById(orderId);
    expect(order.paymentStatus).toBe('pending');
    expect(order.isConfirmed).toBe(false);

    const baseInv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
    expect(baseInv.currentStock).toBe(20);

    const myOrdersRes = await request(app).get('/api/orders/my-orders').set('Cookie', customerCookie);
    expect(myOrdersRes.body.data.orders).toHaveLength(0);
  });

  it('7. Verification API error does NOT mark payment failed and remains safely re-verifiable', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/test-err',
      status: 'success',
      apiVersion: 'v1',
    });

    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { txRef, orderId } = createRes.body.data;

    jest.spyOn(paymentService, 'verifyTransaction').mockRejectedValueOnce(new Error('Chapa 503 unavailable'));

    const errRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });

    expect(errRes.status).toBe(502);
    expect(errRes.body.data.code).toBe('VERIFICATION_ERROR');
    expect(errRes.body.data.retryable).toBe(true);

    const attemptAfterErr = await PaymentAttempt.findOne({ txRef });
    expect(attemptAfterErr.status).toBe('pending');
    expect(attemptAfterErr.verificationState).toBe('verification_error');

    // Now Chapa recovers and returns success on next check
    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'success',
      amount: 680,
      currency: 'ETB',
      reference: 'CHAPA_RECOVERED',
      txRef,
    });

    const okRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.isConfirmed).toBe(true);

    const order = await Order.findById(orderId);
    expect(order.paymentStatus).toBe('paid');
  });

  it('8, 9, 10. Rejects invalid txRef, mismatched txRef, amount mismatch, and currency mismatch', async () => {
    const missingRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef: 'tx-nonexistent-999' });
    expect(missingRes.status).toBe(404);

    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/test-val',
      status: 'success',
      apiVersion: 'v1',
    });
    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { txRef } = createRes.body.data;

    // txRef mismatch inside response
    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'success',
      amount: 680,
      currency: 'ETB',
      txRef: 'tx-other-ref',
    });
    const txMismatchRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });
    expect(txMismatchRes.status).toBe(400);
    expect(txMismatchRes.body.message).toMatch(/Transaction reference mismatch/i);

    // Amount mismatch
    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'success',
      amount: 100,
      currency: 'ETB',
      txRef,
    });
    const amtMismatchRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });
    expect(amtMismatchRes.status).toBe(400);
    expect(amtMismatchRes.body.message).toMatch(/amount mismatch/i);

    // Currency mismatch
    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'success',
      amount: 680,
      currency: 'USD',
      txRef,
    });
    const currMismatchRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef });
    expect(currMismatchRes.status).toBe(400);
    expect(currMismatchRes.body.message).toMatch(/Currency mismatch/i);

    const baseInv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
    expect(baseInv.currentStock).toBe(20);
  });

  it('11, 12, 13. Concurrent verify + duplicate webhook deducts inventory exactly once', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/test-conc',
      status: 'success',
      apiVersion: 'v1',
    });
    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { txRef } = createRes.body.data;

    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValue({
      status: 'success',
      amount: 680,
      currency: 'ETB',
      reference: 'CHAPA_CONC_REF',
      txRef,
    });

    const [r1, r2, wh1] = await Promise.all([
      request(app).post('/api/orders/verify-payment').set('Cookie', customerCookie).send({ txRef }),
      request(app).post('/api/orders/verify-payment').set('Cookie', customerCookie).send({ txRef }),
      request(app).post('/api/orders/chapa/webhook').send({ tx_ref: txRef, status: 'success' }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(wh1.status).toBe(200);

    const baseInv = await InventoryItem.findOne({ linkedPizzaOption: baseOpt._id });
    expect(baseInv.currentStock).toBe(18); // Decremented by 2 ONLY ONCE!
  });

  it('14. Payment retry generates fresh txRef, keeps audit history, prevents duplicate orders, and blocks retry after paid', async () => {
    jest.spyOn(paymentService, 'initializeTransaction')
      .mockResolvedValueOnce({ checkoutUrl: 'https://checkout.chapa.co/try1', status: 'success', apiVersion: 'v1' })
      .mockResolvedValueOnce({ checkoutUrl: 'https://checkout.chapa.co/try2', status: 'success', apiVersion: 'v1' });

    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { orderId, txRef: firstTxRef } = createRes.body.data;

    // First attempt fails
    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'failed',
      amount: 680,
      currency: 'ETB',
      txRef: firstTxRef,
    });
    await request(app).post('/api/orders/verify-payment').set('Cookie', customerCookie).send({ txRef: firstTxRef });

    // Customer retries payment
    const retryRes = await request(app)
      .post('/api/orders/retry-payment')
      .set('Cookie', customerCookie)
      .send({ orderId });

    expect(retryRes.status).toBe(200);
    const secondTxRef = retryRes.body.data.txRef;
    expect(secondTxRef).toBeDefined();
    expect(secondTxRef).not.toBe(firstTxRef);
    expect(retryRes.body.data.orderId).toBe(orderId);
    expect(retryRes.body.data.attemptNumber).toBe(2);

    // Still only 1 Order document, 2 PaymentAttempt documents
    expect(await Order.countDocuments()).toBe(1);
    expect(await PaymentAttempt.countDocuments({ order: orderId })).toBe(2);

    // Second attempt succeeds
    jest.spyOn(paymentService, 'verifyTransaction').mockResolvedValueOnce({
      status: 'success',
      amount: 680,
      currency: 'ETB',
      reference: 'CHAPA_RETRY_OK',
      txRef: secondTxRef,
    });
    const okRes = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', customerCookie)
      .send({ txRef: secondTxRef });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.isConfirmed).toBe(true);

    // Trying to retry an already-paid order is rejected with 409
    const doubleRetryRes = await request(app)
      .post('/api/orders/retry-payment')
      .set('Cookie', customerCookie)
      .send({ orderId });
    expect(doubleRetryRes.status).toBe(409);
  });

  it('15. Customer cannot verify, retry, or access another customer order/payment', async () => {
    jest.spyOn(paymentService, 'initializeTransaction').mockResolvedValueOnce({
      checkoutUrl: 'https://checkout.chapa.co/isolated',
      status: 'success',
      apiVersion: 'v1',
    });
    const createRes = await request(app)
      .post('/api/orders/create-order')
      .set('Cookie', customerCookie)
      .send(createPayload());
    const { orderId, txRef } = createRes.body.data;

    const verifyOther = await request(app)
      .post('/api/orders/verify-payment')
      .set('Cookie', otherCustomerCookie)
      .send({ txRef });
    expect(verifyOther.status).toBe(403);

    const retryOther = await request(app)
      .post('/api/orders/retry-payment')
      .set('Cookie', otherCustomerCookie)
      .send({ orderId });
    expect(retryOther.status).toBe(403);

    const statusOther = await request(app)
      .get(`/api/orders/${orderId}/status`)
      .set('Cookie', otherCustomerCookie);
    expect(statusOther.status).toBe(403);
  });
});
