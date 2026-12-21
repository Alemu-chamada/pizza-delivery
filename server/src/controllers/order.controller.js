const mongoose = require('mongoose');
const Admin = require('../models/Admin.model');
const User = require('../models/User.model');
const Order = require('../models/Order.model');
const PaymentAttempt = require('../models/PaymentAttempt.model');
const PizzaOption = require('../models/PizzaOption.model');
const EmailService = require('../services/email.service');
const paymentService = require('../services/payment.service');
const inventoryService = require('../services/inventory.service');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const notifyAdminOperationalAlert = async (type, payload) => {
  if (process.env.NODE_ENV === 'test' || !EmailService.isConfigured()) {
    return;
  }
  try {
    const admin = await Admin.findOne().select('notificationPreferences');
    const prefs = admin?.notificationPreferences || {};

    let customerName = payload.customerName || '';
    let customerEmail = payload.customerEmail || '';
    if (!customerEmail && payload.customerId) {
      const cust = (await User.findById(payload.customerId).select('name email'))
        || (await Admin.findById(payload.customerId).select('name email'));
      customerName = cust?.name || '';
      customerEmail = cust?.email || '';
    }

    if (type === 'new_order' && prefs.newOrderAlerts !== false) {
      await EmailService.sendNewOrderAlert({
        ...payload,
        customerName,
        customerEmail,
      });
    } else if (type === 'failed_payment' && prefs.failedPaymentAlerts !== false) {
      await EmailService.sendFailedPaymentAlert({
        ...payload,
        customerName,
        customerEmail,
      });
    }
  } catch (err) {
    console.error('[OrderAlert] Admin alert email error:', err.message);
  }
};

/**
 * Order Controller
 * Manages pizza option validation, authoritative ETB pricing, Chapa checkout initialization,
 * payment retries with fresh txRef, server-side verification, idempotent order confirmation,
 * and atomic once-only inventory decrements.
 */

const inFlightOrderLocks = new Map();

/**
 * Serialize concurrent finalization calls for the same order ID within a process.
 * Prevents duplicate inventory decrements if verify-payment and webhook arrive simultaneously.
 * @param {string} orderId
 * @param {Function} fn
 * @returns {Promise<any>}
 */
const withOrderLock = async (orderId, fn) => {
  const key = orderId.toString();
  const prev = inFlightOrderLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  inFlightOrderLocks.set(key, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (inFlightOrderLocks.get(key) === chained) {
      inFlightOrderLocks.delete(key);
    }
  }
};

/**
 * Sanitize transaction reference strings (strips malformed concatenated query params).
 */
const sanitizeTxRef = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  return raw.split('?')[0].split('&')[0].trim();
};

/**
 * Build callback and return URLs for Chapa initialization.
 */
const buildChapaUrls = (txRef) => {
  const clientOrigin = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '');
  const serverPort = process.env.PORT || 5001;
  const serverOrigin = (process.env.SERVER_ORIGIN || `http://localhost:${serverPort}`).trim().replace(/\/+$/, '');

  let returnUrl = `${clientOrigin}/payment?tx_ref=${encodeURIComponent(txRef)}`;
  if (process.env.CHAPA_RETURN_URL) {
    const baseReturn = process.env.CHAPA_RETURN_URL.trim().replace(/\/+$/, '');
    returnUrl = baseReturn.includes('tx_ref=')
      ? baseReturn
      : `${baseReturn}?tx_ref=${encodeURIComponent(txRef)}`;
  }

  const callbackUrl = (process.env.CHAPA_CALLBACK_URL || `${serverOrigin}/api/orders/chapa/webhook`).trim();
  return { returnUrl, callbackUrl };
};

/**
 * Validate pizza options from DB, verify availability & categories,
 * compute authoritative ETB total, and check inventory stock.
 */
const validateAndPricePizza = async ({
  base,
  sauce,
  cheese,
  vegetables = [],
  quantity = 1,
}) => {
  const parsedQty = Number(quantity);
  if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 20) {
    const err = new Error('Quantity must be an integer between 1 and 20');
    err.statusCode = 400;
    throw err;
  }

  if (!base || !sauce || !cheese) {
    const err = new Error('Base, sauce, and cheese selections are required');
    err.statusCode = 400;
    throw err;
  }

  if (
    !mongoose.Types.ObjectId.isValid(base)
    || !mongoose.Types.ObjectId.isValid(sauce)
    || !mongoose.Types.ObjectId.isValid(cheese)
  ) {
    const err = new Error('Invalid ID format for base, sauce, or cheese');
    err.statusCode = 400;
    throw err;
  }

  if (!Array.isArray(vegetables)) {
    const err = new Error('Vegetables must be an array of option IDs');
    err.statusCode = 400;
    throw err;
  }

  const uniqueVegIds = Array.from(new Set(vegetables.map((v) => v.toString())));
  for (let i = 0; i < uniqueVegIds.length; i += 1) {
    if (!mongoose.Types.ObjectId.isValid(uniqueVegIds[i])) {
      const err = new Error(`Invalid vegetable option ID: ${uniqueVegIds[i]}`);
      err.statusCode = 400;
      throw err;
    }
  }

  const vegQuery = uniqueVegIds.length > 0
    ? PizzaOption.find({ _id: { $in: uniqueVegIds } })
    : Promise.resolve([]);

  const [baseOption, sauceOption, cheeseOption, vegOptions] = await Promise.all([
    PizzaOption.findById(base),
    PizzaOption.findById(sauce),
    PizzaOption.findById(cheese),
    vegQuery,
  ]);

  if (!baseOption || !baseOption.isAvailable) {
    const err = new Error('Selected base option is not available or does not exist');
    err.statusCode = 400;
    throw err;
  }
  if (!sauceOption || !sauceOption.isAvailable) {
    const err = new Error('Selected sauce option is not available or does not exist');
    err.statusCode = 400;
    throw err;
  }
  if (!cheeseOption || !cheeseOption.isAvailable) {
    const err = new Error('Selected cheese option is not available or does not exist');
    err.statusCode = 400;
    throw err;
  }
  if (vegOptions.length !== uniqueVegIds.length) {
    const err = new Error('One or more selected vegetable options do not exist');
    err.statusCode = 400;
    throw err;
  }

  const unavailableVeg = vegOptions.find((v) => !v.isAvailable);
  if (unavailableVeg) {
    const err = new Error(`Vegetable option ${unavailableVeg.name} is not available`);
    err.statusCode = 400;
    throw err;
  }

  if (baseOption.category !== 'base') {
    const err = new Error(`Option ${baseOption.name} is not a valid base`);
    err.statusCode = 400;
    throw err;
  }
  if (sauceOption.category !== 'sauce') {
    const err = new Error(`Option ${sauceOption.name} is not a valid sauce`);
    err.statusCode = 400;
    throw err;
  }
  if (cheeseOption.category !== 'cheese') {
    const err = new Error(`Option ${cheeseOption.name} is not a valid cheese`);
    err.statusCode = 400;
    throw err;
  }
  const mismatchedVeg = vegOptions.find((v) => v.category !== 'vegetable');
  if (mismatchedVeg) {
    const err = new Error(`Option ${mismatchedVeg.name} is not a valid vegetable`);
    err.statusCode = 400;
    throw err;
  }

  const vegTotal = vegOptions.reduce((acc, v) => acc + (v.basePrice || 0), 0);
  const unitPrice = (baseOption.basePrice || 0)
    + (sauceOption.basePrice || 0)
    + (cheeseOption.basePrice || 0)
    + vegTotal;
  const totalPrice = unitPrice * parsedQty;

  const allOptionIds = [
    baseOption._id,
    sauceOption._id,
    cheeseOption._id,
    ...vegOptions.map((v) => v._id),
  ];

  const stockStatus = await inventoryService.checkStock(allOptionIds, parsedQty);
  if (!stockStatus.available) {
    const err = new Error(`Ingredient out of stock: ${stockStatus.missingItem}`);
    err.statusCode = 409;
    throw err;
  }

  return {
    parsedQty,
    baseOption,
    sauceOption,
    cheeseOption,
    vegOptions,
    totalPrice,
  };
};

/**
 * Helper to finalize an order payment idempotently.
 * Validates transaction data, checks stock, atomically decrements inventory once,
 * confirms the order, and updates the linked PaymentAttempt.
 *
 * @param {Order} order - Mongoose order document
 * @param {object} verificationData - Verified data from Chapa API
 * @param {PaymentAttempt|null} [attempt=null] - Matching PaymentAttempt document
 * @returns {Promise<{ order: Order, alreadyPaid: boolean }>}
 */
/* eslint-disable no-param-reassign */
const finalizeOrderPayment = (
  order,
  verificationData,
  attempt = null,
) => withOrderLock(order._id, async () => {
  // Re-read authoritative DB state inside the lock to avoid stale in-memory snapshots
  const latestOrder = (await Order.findById(order._id)) || order;
  const latestAttempt = attempt ? ((await PaymentAttempt.findById(attempt._id)) || attempt) : null;

  // 1. Idempotency check: if already confirmed & inventory deducted, do not double-decrement
  if (latestOrder.paymentStatus === 'paid' && latestOrder.inventoryDeducted) {
    if (latestAttempt && latestAttempt.status !== 'paid') {
      latestAttempt.status = 'paid';
      latestAttempt.verificationState = 'verified';
      latestAttempt.verifiedAt = latestAttempt.verifiedAt || new Date();
      latestAttempt.providerReference = (
        verificationData.reference || latestAttempt.providerReference
      );
      latestAttempt.updatedAt = new Date();
      await latestAttempt.save();
    }
    Object.assign(order, latestOrder.toObject ? latestOrder.toObject() : latestOrder);
    return { order: latestOrder, alreadyPaid: true };
  }

  // Legacy paid guard (for pre-migration docs where inventoryDeducted may not be stamped)
  if (latestOrder.paymentStatus === 'paid') {
    Object.assign(order, latestOrder.toObject ? latestOrder.toObject() : latestOrder);
    return { order: latestOrder, alreadyPaid: true };
  }

  // Use fresh references for mutations below
  attempt = latestAttempt;
  order = latestOrder;

  const now = new Date();

  // 2. Validate payment status
  const paidStatus = (verificationData.status || '').toLowerCase();
  if (paidStatus === 'pending') {
    if (attempt) {
      attempt.lastCheckedAt = now;
      attempt.verificationState = 'pending';
      attempt.updatedAt = now;
      await attempt.save();
    }
    const err = new Error('Payment is still pending with Chapa. Please complete the transaction.');
    err.statusCode = 400;
    err.code = 'PAYMENT_PENDING';
    throw err;
  }

  if (paidStatus !== 'success') {
    const isCancelled = paidStatus === 'cancelled';
    const failMessage = isCancelled
      ? 'Payment was cancelled. Your order has not been placed.'
      : `Payment verification failed: status is ${paidStatus || 'failed'}`;

    order.paymentStatus = 'failed';
    order.isConfirmed = false;
    order.orderStatus = 'Awaiting Payment';
    order.failureReason = failMessage;
    order.updatedAt = now;
    await order.save();

    if (attempt) {
      attempt.status = isCancelled ? 'cancelled' : 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = failMessage;
      attempt.lastCheckedAt = now;
      attempt.updatedAt = now;
      await attempt.save();
    }

    notifyAdminOperationalAlert('failed_payment', {
      txRef: attempt?.txRef || order.txRef,
      customerId: order.customer,
      amount: attempt?.amount ?? order.totalPrice,
      status: isCancelled ? 'cancelled' : 'failed',
      reason: failMessage,
    });

    const err = new Error(failMessage);
    err.statusCode = 400;
    err.code = isCancelled ? 'PAYMENT_CANCELLED' : 'PAYMENT_FAILED';
    throw err;
  }

  // 3. Validate transaction reference against expected attempt / order txRef
  const expectedTxRef = attempt?.txRef || order.txRef;
  if (
    verificationData.txRef
    && expectedTxRef
    && verificationData.txRef !== expectedTxRef
    && verificationData.txRef !== attempt?.providerReference
  ) {
    const mismatchMsg = `Transaction reference mismatch: expected ${expectedTxRef}, received ${verificationData.txRef}`;
    order.paymentStatus = 'failed';
    order.isConfirmed = false;
    order.orderStatus = 'Awaiting Payment';
    order.failureReason = mismatchMsg;
    order.updatedAt = now;
    await order.save();

    if (attempt) {
      attempt.status = 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = mismatchMsg;
      attempt.lastCheckedAt = now;
      attempt.updatedAt = now;
      await attempt.save();
    }

    const err = new Error(mismatchMsg);
    err.statusCode = 400;
    err.code = 'TX_REF_MISMATCH';
    throw err;
  }

  // 4. Validate currency
  const paidCurrency = (verificationData.currency || '').toUpperCase();
  if (paidCurrency !== 'ETB') {
    const currMsg = `Currency mismatch: expected ETB, received ${paidCurrency}`;
    order.paymentStatus = 'failed';
    order.isConfirmed = false;
    order.orderStatus = 'Awaiting Payment';
    order.failureReason = currMsg;
    order.updatedAt = now;
    await order.save();

    if (attempt) {
      attempt.status = 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = currMsg;
      attempt.lastCheckedAt = now;
      attempt.updatedAt = now;
      await attempt.save();
    }

    const err = new Error(currMsg);
    err.statusCode = 400;
    err.code = 'CURRENCY_MISMATCH';
    throw err;
  }

  // 5. Validate authoritative amount (allowing Chapa customer-paid processing fee `charge`)
  const expectedAmount = Number(attempt?.amount ?? order.totalPrice);
  const paidAmount = Number(verificationData.amount);
  const gatewayCharge = Number(verificationData.charge ?? verificationData.raw?.charge ?? 0) || 0;
  const matchesTotalDirectly = Math.abs(expectedAmount - paidAmount) <= 0.01;
  const matchesNetAfterCharge = gatewayCharge > 0
    && Math.abs(expectedAmount - (paidAmount - gatewayCharge)) <= 0.01;

  if (!Number.isFinite(paidAmount) || (!matchesTotalDirectly && !matchesNetAfterCharge)) {
    const amountMsg = `Payment amount mismatch: expected ${expectedAmount} ETB, got ${paidAmount} ETB`;
    order.paymentStatus = 'failed';
    order.isConfirmed = false;
    order.orderStatus = 'Awaiting Payment';
    order.failureReason = amountMsg;
    order.updatedAt = now;
    await order.save();

    if (attempt) {
      attempt.status = 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = amountMsg;
      attempt.lastCheckedAt = now;
      attempt.updatedAt = now;
      await attempt.save();
    }

    const err = new Error(amountMsg);
    err.statusCode = 400;
    err.code = 'AMOUNT_MISMATCH';
    throw err;
  }

  // 6. Re-check stock levels before confirming
  const allOptionIds = [
    order.items.base,
    order.items.sauce,
    order.items.cheese,
    ...(order.items.vegetables || []),
  ];

  const orderQuantity = Math.max(1, Number(order.quantity) || 1);
  const postStockCheck = await inventoryService.checkStock(allOptionIds, orderQuantity);
  if (!postStockCheck.available) {
    const stockMsg = `Ingredient out of stock during payment verification: ${postStockCheck.missingItem}`;
    order.paymentStatus = 'failed';
    order.isConfirmed = false;
    order.orderStatus = 'Awaiting Payment';
    order.failureReason = stockMsg;
    order.updatedAt = now;
    await order.save();

    if (attempt) {
      attempt.status = 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = stockMsg;
      attempt.lastCheckedAt = now;
      attempt.updatedAt = now;
      await attempt.save();
    }

    const err = new Error(stockMsg);
    err.statusCode = 409;
    throw err;
  }

  // 7. Atomic confirmation and single inventory decrement
  const isTxAvailable = global.TRANSACTION_AVAILABLE !== false;
  const nextOrderStatus = (!order.orderStatus || order.orderStatus === 'Awaiting Payment')
    ? 'Order Received'
    : order.orderStatus;

  if (isTxAvailable) {
    const session = await mongoose.startSession();
    try {
      session.startTransaction();

      const freshOrder = await Order.findById(order._id).session(session);
      if (freshOrder && (freshOrder.paymentStatus === 'paid' || freshOrder.inventoryDeducted)) {
        await session.abortTransaction();
        return { order: freshOrder, alreadyPaid: true };
      }

      await inventoryService.decrementStock(allOptionIds, session, order._id, orderQuantity);

      order.paymentStatus = 'paid';
      order.isConfirmed = true;
      order.orderStatus = nextOrderStatus;
      order.confirmedAt = order.confirmedAt || now;
      order.inventoryDeducted = true;
      order.inventoryDeductedAt = now;
      order.paymentReference = verificationData.reference || order.paymentReference || null;
      order.paidAt = now;
      order.failureReason = '';
      order.updatedAt = now;
      await order.save({ session });

      if (attempt) {
        attempt.status = 'paid';
        attempt.verificationState = 'verified';
        attempt.providerReference = verificationData.reference || attempt.providerReference;
        attempt.gatewayCharge = gatewayCharge;
        attempt.failureReason = '';
        attempt.lastCheckedAt = now;
        attempt.verifiedAt = now;
        attempt.updatedAt = now;
        await attempt.save({ session });
      }

      await session.commitTransaction();
    } catch (txErr) {
      await session.abortTransaction();
      throw txErr;
    } finally {
      session.endSession();
    }
  } else {
    const claimedOrder = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: { $ne: 'paid' }, inventoryDeducted: { $ne: true } },
      {
        $set: {
          paymentStatus: 'paid',
          isConfirmed: true,
          orderStatus: nextOrderStatus,
          confirmedAt: order.confirmedAt || now,
          inventoryDeducted: true,
          inventoryDeductedAt: now,
          paymentReference: verificationData.reference || order.paymentReference || null,
          paidAt: now,
          failureReason: '',
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (!claimedOrder) {
      const existingPaid = await Order.findById(order._id);
      return { order: existingPaid || order, alreadyPaid: true };
    }

    order.paymentStatus = claimedOrder.paymentStatus;
    order.isConfirmed = claimedOrder.isConfirmed;
    order.orderStatus = claimedOrder.orderStatus;
    order.confirmedAt = claimedOrder.confirmedAt;
    order.inventoryDeducted = claimedOrder.inventoryDeducted;
    order.inventoryDeductedAt = claimedOrder.inventoryDeductedAt;
    order.paymentReference = claimedOrder.paymentReference;
    order.paidAt = claimedOrder.paidAt;
    order.failureReason = '';
    order.updatedAt = claimedOrder.updatedAt;

    await inventoryService.decrementStock(allOptionIds, null, order._id, orderQuantity);

    if (attempt) {
      attempt.status = 'paid';
      attempt.verificationState = 'verified';
      attempt.providerReference = verificationData.reference || attempt.providerReference;
      attempt.gatewayCharge = gatewayCharge;
      attempt.failureReason = '';
      attempt.lastCheckedAt = now;
      attempt.verifiedAt = now;
      attempt.updatedAt = now;
      await attempt.save();
    }
  }

  notifyAdminOperationalAlert('new_order', {
    orderId: order._id,
    customerId: order.customer,
    totalPrice: order.totalPrice,
    quantity: order.quantity || 1,
    txRef: order.txRef,
  });

  return { order, alreadyPaid: false };
});

/**
 * Validates pizza options, computes authoritative price in ETB from DB,
 * checks inventory, creates a pending PaymentAttempt, initializes Chapa checkout,
 * and creates an unconfirmed Order (`Awaiting Payment`).
 * POST /api/orders/create-order or POST /api/orders/create-chapa-order
 */
const createOrder = async (req, res) => {
  try {
    const {
      base,
      sauce,
      cheese,
      vegetables = [],
      quantity = 1,
      deliveryDetails = {},
    } = req.body;

    const sanitizedDelivery = {
      address: typeof deliveryDetails?.address === 'string' ? deliveryDetails.address.trim().slice(0, 300) : '',
      phone: typeof deliveryDetails?.phone === 'string' ? deliveryDetails.phone.trim().slice(0, 40) : '',
      notes: typeof deliveryDetails?.notes === 'string' ? deliveryDetails.notes.trim().slice(0, 300) : '',
    };

    let validated;
    try {
      validated = await validateAndPricePizza({
        base,
        sauce,
        cheese,
        vegetables,
        quantity,
      });
    } catch (valErr) {
      return errorResponse(res, valErr.message, valErr.statusCode || 400);
    }

    const {
      parsedQty,
      baseOption,
      sauceOption,
      cheeseOption,
      vegOptions,
      totalPrice,
    } = validated;

    const pendingOrderId = new mongoose.Types.ObjectId();
    const txRef = paymentService.generateTxRef();
    const { returnUrl, callbackUrl } = buildChapaUrls(txRef);

    const nameParts = (req.user.name || 'Customer').trim().split(/\s+/);
    const firstName = nameParts[0] || 'Customer';
    const lastName = nameParts.slice(1).join(' ') || 'User';

    // Record payment attempt for audit trail
    const attempt = await PaymentAttempt.create({
      txRef,
      customer: req.user._id,
      amount: totalPrice,
      currency: 'ETB',
      provider: 'chapa',
      status: 'pending',
      verificationState: 'pending',
      attemptNumber: 1,
    });

    // Initialize transaction with Chapa
    let chapaResponse;
    try {
      chapaResponse = await paymentService.initializeTransaction({
        amount: totalPrice,
        currency: 'ETB',
        email: req.user.email,
        firstName,
        lastName,
        txRef,
        callbackUrl,
        returnUrl,
      });
    } catch (chapaErr) {
      attempt.status = 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = chapaErr.message || 'Gateway initialization error';
      attempt.updatedAt = new Date();
      await attempt.save().catch(() => {});

      return errorResponse(
        res,
        'Failed to initialize payment with Chapa payment gateway. Please try again shortly.',
        502,
      );
    }

    // Persist unconfirmed Order (NOT confirmed until payment is verified)
    const order = await Order.create({
      _id: pendingOrderId,
      customer: req.user._id,
      items: {
        base: baseOption._id,
        sauce: sauceOption._id,
        cheese: cheeseOption._id,
        vegetables: vegOptions.map((v) => v._id),
      },
      totalPrice,
      quantity: parsedQty,
      deliveryDetails: sanitizedDelivery,
      currency: 'ETB',
      paymentStatus: 'pending',
      orderStatus: 'Awaiting Payment',
      isConfirmed: false,
      inventoryDeducted: false,
      paymentProvider: 'chapa',
      txRef,
      latestAttemptId: attempt._id,
    });

    attempt.order = order._id;
    attempt.checkoutUrl = chapaResponse.checkoutUrl || '';
    attempt.apiVersion = chapaResponse.apiVersion === 'v2' ? 'v2' : 'v1';
    attempt.providerReference = chapaResponse.providerReference || null;
    attempt.updatedAt = new Date();
    await attempt.save();

    return successResponse(
      res,
      {
        orderId: order._id,
        attemptId: attempt._id,
        txRef,
        amount: order.totalPrice,
        currency: 'ETB',
        checkoutUrl: chapaResponse.checkoutUrl,
        isConfirmed: false,
      },
      201,
      'Payment session initialized. Complete payment with Chapa to place your order.',
    );
  } catch (err) {
    console.error('Error in createOrder:', err.message);
    return errorResponse(res, 'Internal server error initializing checkout', 500);
  }
};

/**
 * Start a safe payment retry for an unconfirmed/failed order using a fresh txRef.
 * Prevents duplicate confirmed orders and never retries an already-paid order.
 * POST /api/orders/retry-payment
 */
const retryPayment = async (req, res) => {
  try {
    const rawTxRef = sanitizeTxRef(req.body.txRef || req.body.tx_ref);
    const { orderId } = req.body;

    if (!orderId && !rawTxRef) {
      return errorResponse(res, 'orderId or txRef is required to retry payment', 400);
    }

    let order = null;
    if (orderId && mongoose.Types.ObjectId.isValid(orderId)) {
      order = await Order.findById(orderId);
    } else if (rawTxRef) {
      const prevAttempt = await PaymentAttempt.findOne({ txRef: rawTxRef });
      if (prevAttempt?.order) {
        order = await Order.findById(prevAttempt.order);
      } else {
        order = await Order.findOne({ txRef: rawTxRef });
      }
    }

    if (!order) {
      return errorResponse(res, 'Pending order not found for payment retry', 404);
    }

    if (order.customer.toString() !== req.user._id.toString()) {
      return errorResponse(res, 'Unauthorized: order belongs to another customer', 403);
    }

    if (order.paymentStatus === 'paid' || order.isConfirmed) {
      return errorResponse(res, 'This order has already been paid and confirmed.', 409);
    }

    // Re-validate pizza options and inventory stock at retry time
    let validated;
    try {
      validated = await validateAndPricePizza({
        base: order.items.base,
        sauce: order.items.sauce,
        cheese: order.items.cheese,
        vegetables: order.items.vegetables || [],
        quantity: order.quantity || 1,
      });
    } catch (valErr) {
      return errorResponse(res, valErr.message, valErr.statusCode || 400);
    }

    const newTxRef = paymentService.generateTxRef();
    const { returnUrl, callbackUrl } = buildChapaUrls(newTxRef);
    const prevAttemptsCount = await PaymentAttempt.countDocuments({ order: order._id });

    const attempt = await PaymentAttempt.create({
      txRef: newTxRef,
      order: order._id,
      customer: req.user._id,
      amount: validated.totalPrice,
      currency: 'ETB',
      provider: 'chapa',
      status: 'pending',
      verificationState: 'pending',
      attemptNumber: prevAttemptsCount + 1,
    });

    const nameParts = (req.user.name || 'Customer').trim().split(/\s+/);
    const firstName = nameParts[0] || 'Customer';
    const lastName = nameParts.slice(1).join(' ') || 'User';

    let chapaResponse;
    try {
      chapaResponse = await paymentService.initializeTransaction({
        amount: validated.totalPrice,
        currency: 'ETB',
        email: req.user.email,
        firstName,
        lastName,
        txRef: newTxRef,
        callbackUrl,
        returnUrl,
      });
    } catch (chapaErr) {
      attempt.status = 'failed';
      attempt.verificationState = 'failed';
      attempt.failureReason = chapaErr.message || 'Gateway initialization error';
      attempt.updatedAt = new Date();
      await attempt.save().catch(() => {});

      return errorResponse(
        res,
        'Failed to start a new payment attempt with Chapa. Please try again.',
        502,
      );
    }

    attempt.checkoutUrl = chapaResponse.checkoutUrl || '';
    attempt.apiVersion = chapaResponse.apiVersion === 'v2' ? 'v2' : 'v1';
    attempt.providerReference = chapaResponse.providerReference || null;
    attempt.updatedAt = new Date();
    await attempt.save();

    order.txRef = newTxRef;
    order.totalPrice = validated.totalPrice;
    order.paymentStatus = 'pending';
    order.orderStatus = 'Awaiting Payment';
    order.isConfirmed = false;
    order.latestAttemptId = attempt._id;
    order.failureReason = '';
    order.updatedAt = new Date();
    await order.save();

    return successResponse(
      res,
      {
        orderId: order._id,
        attemptId: attempt._id,
        attemptNumber: attempt.attemptNumber,
        txRef: newTxRef,
        amount: order.totalPrice,
        currency: 'ETB',
        checkoutUrl: chapaResponse.checkoutUrl,
        isConfirmed: false,
      },
      200,
      'New Chapa payment session initialized.',
    );
  } catch (err) {
    console.error('Error in retryPayment:', err.message);
    return errorResponse(res, 'Internal server error retrying payment', 500);
  }
};

/**
 * Verifies Chapa transaction server-side, validates txRef, amount, and currency,
 * and atomically confirms payment + decrements inventory.
 * Distinguishes pending, failed/cancelled, and verification errors safely.
 * POST /api/orders/verify-payment
 */
const verifyPayment = async (req, res) => {
  try {
    const rawTxRef = sanitizeTxRef(
      req.body.txRef
      || req.body.tx_ref
      || req.body.trx_ref
      || req.body.merchant_reference
      || req.body.payment_reference,
    );
    const { orderId } = req.body;

    if (!rawTxRef && !orderId) {
      return errorResponse(res, 'txRef or orderId is required for payment verification', 400);
    }

    let attempt = null;
    let order = null;

    if (rawTxRef) {
      attempt = await PaymentAttempt.findOne({
        $or: [{ txRef: rawTxRef }, { providerReference: rawTxRef }],
      });
      if (attempt?.order) {
        order = await Order.findById(attempt.order);
      }
      if (!order) {
        order = await Order.findOne({ txRef: rawTxRef });
      }
    } else if (orderId) {
      if (!mongoose.Types.ObjectId.isValid(orderId)) {
        return errorResponse(res, 'Invalid order ID format', 400);
      }
      order = await Order.findById(orderId);
      if (order?.txRef) {
        attempt = await PaymentAttempt.findOne({ txRef: order.txRef });
      }
    }

    if (!order) {
      return errorResponse(res, 'Order not found for given transaction reference', 404);
    }

    if (order.customer.toString() !== req.user._id.toString()) {
      return errorResponse(res, 'Unauthorized: order belongs to another customer', 403);
    }

    // Idempotency check: if already confirmed, return success immediately
    if (order.paymentStatus === 'paid') {
      return successResponse(
        res,
        {
          orderId: order._id,
          orderStatus: order.orderStatus,
          paymentStatus: order.paymentStatus,
          isConfirmed: true,
          txRef: order.txRef,
          paymentReference: order.paymentReference,
          total: order.totalPrice,
          currency: order.currency || 'ETB',
          alreadyConfirmed: true,
        },
        200,
        'Payment already verified and confirmed',
      );
    }

    const verifyLookupRef = attempt?.txRef || order.txRef || rawTxRef;
    const verifyOptions = attempt?.apiVersion ? { apiVersion: attempt.apiVersion } : {};

    // Server-side authoritative verification directly with Chapa API
    let verificationData;
    try {
      verificationData = await paymentService.verifyTransaction(verifyLookupRef, verifyOptions);
    } catch (vErr) {
      // Verification API error: do NOT mark order failed, keep it safely retryable
      if (attempt) {
        attempt.verificationState = 'verification_error';
        attempt.lastCheckedAt = new Date();
        attempt.failureReason = vErr.message || 'Verification gateway error';
        attempt.updatedAt = new Date();
        await attempt.save().catch(() => {});
      }

      notifyAdminOperationalAlert('failed_payment', {
        txRef: verifyLookupRef,
        customerId: order.customer,
        amount: attempt?.amount ?? order.totalPrice,
        status: 'verification_error',
        reason: vErr.message || 'Verification gateway error',
      });

      return res.status(502).json({
        success: false,
        message: 'We are unable to confirm your payment with Chapa right now. Please check again shortly.',
        data: {
          code: 'VERIFICATION_ERROR',
          retryable: true,
          orderId: order._id,
          txRef: verifyLookupRef,
          paymentStatus: order.paymentStatus,
          isConfirmed: false,
        },
      });
    }

    const txStatus = (verificationData.status || '').toLowerCase();
    if (txStatus === 'pending') {
      if (attempt) {
        attempt.lastCheckedAt = new Date();
        attempt.verificationState = 'pending';
        attempt.updatedAt = new Date();
        await attempt.save().catch(() => {});
      }
      return successResponse(
        res,
        {
          orderId: order._id,
          orderStatus: 'Awaiting Payment',
          paymentStatus: 'pending',
          isConfirmed: false,
          pending: true,
          txRef: verifyLookupRef,
          total: order.totalPrice,
          currency: order.currency || 'ETB',
        },
        200,
        'Payment is still pending on Chapa. Please complete payment or check again.',
      );
    }

    const { order: finalOrder, alreadyPaid } = await finalizeOrderPayment(
      order,
      verificationData,
      attempt,
    );

    return successResponse(
      res,
      {
        orderId: finalOrder._id,
        orderStatus: finalOrder.orderStatus,
        paymentStatus: finalOrder.paymentStatus,
        isConfirmed: true,
        txRef: verifyLookupRef,
        paymentReference: finalOrder.paymentReference,
        total: finalOrder.totalPrice,
        currency: finalOrder.currency || 'ETB',
        alreadyConfirmed: alreadyPaid,
      },
      200,
      'Payment verified and order confirmed successfully',
    );
  } catch (err) {
    const statusCode = err.statusCode || 500;
    if (statusCode >= 500) {
      console.error('Error in verifyPayment:', err.message);
    }
    return res.status(statusCode).json({
      success: false,
      message: err.message || 'Internal server error verifying payment',
      data: err.code ? { code: err.code, retryable: true } : undefined,
    });
  }
};

/**
 * Verification endpoint via route param:
 * GET /api/orders/verify/:txRef
 */
const verifyPaymentByParam = async (req, res) => {
  req.body = { ...req.body, txRef: req.params.txRef };
  return verifyPayment(req, res);
};

/**
 * Server-to-server webhook callback from Chapa (supports v1 and v2 payloads).
 * POST /api/orders/chapa/webhook or POST /api/orders/webhook
 */
const handleChapaWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-chapa-signature'] || req.headers['chapa-signature'];
    const mustVerifySignature = process.env.NODE_ENV === 'production'
      || Boolean(process.env.CHAPA_WEBHOOK_SECRET)
      || Boolean(signature);

    if (mustVerifySignature) {
      const rawPayload = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
      if (!paymentService.verifyWebhookSignature(rawPayload, signature)) {
        return errorResponse(res, 'Invalid or missing Chapa webhook signature', 401);
      }
    }

    const rawTxRef = sanitizeTxRef(
      req.body?.tx_ref
      || req.body?.txRef
      || req.body?.merchant_reference
      || req.body?.data?.merchant_reference
      || req.body?.data?.tx_ref
      || req.body?.payment_reference
      || req.body?.data?.payment_reference,
    );

    if (!rawTxRef) {
      return errorResponse(res, 'Missing tx_ref in webhook payload', 400);
    }

    const attempt = await PaymentAttempt.findOne({
      $or: [{ txRef: rawTxRef }, { providerReference: rawTxRef }],
    });
    const order = attempt?.order
      ? await Order.findById(attempt.order)
      : await Order.findOne({ txRef: rawTxRef });

    if (!order) {
      return errorResponse(res, 'Order not found for given tx_ref', 404);
    }

    if (order.paymentStatus === 'paid') {
      if (attempt) {
        await PaymentAttempt.updateOne(
          { _id: attempt._id },
          {
            $push: {
              webhookEvents: {
                event: String(req.body?.event || 'webhook'),
                status: String(req.body?.status || req.body?.data?.status || ''),
                rawTxRef,
                receivedAt: new Date(),
              },
            },
          },
        ).catch(() => {});
      }
      return res.status(200).json({ status: 'already_paid' });
    }

    // Authoritative direct check with Chapa
    const verifyLookupRef = attempt?.txRef || order.txRef || rawTxRef;
    const verifyOptions = attempt?.apiVersion ? { apiVersion: attempt.apiVersion } : {};
    const verificationData = await paymentService.verifyTransaction(verifyLookupRef, verifyOptions);

    if (verificationData.status === 'pending') {
      if (attempt) {
        await PaymentAttempt.updateOne(
          { _id: attempt._id },
          {
            $push: {
              webhookEvents: {
                event: String(req.body?.event || 'webhook'),
                status: 'pending',
                rawTxRef,
                receivedAt: new Date(),
              },
            },
          },
        ).catch(() => {});
      }
      return res.status(200).json({ status: 'pending', orderId: order._id });
    }

    await finalizeOrderPayment(order, verificationData, attempt);

    if (attempt) {
      await PaymentAttempt.updateOne(
        { _id: attempt._id },
        {
          $push: {
            webhookEvents: {
              event: String(req.body?.event || 'webhook'),
              status: String(req.body?.status || req.body?.data?.status || verificationData.status || ''),
              rawTxRef,
              receivedAt: new Date(),
            },
          },
        },
      ).catch(() => {});
    }

    return res.status(200).json({
      status: 'success',
      orderId: order._id,
    });
  } catch (err) {
    if (err.code === 'PAYMENT_PENDING') {
      return res.status(200).json({ status: 'pending' });
    }
    if (err.code === 'PAYMENT_FAILED' || err.code === 'PAYMENT_CANCELLED') {
      return res.status(200).json({ status: 'recorded_failed', message: err.message });
    }
    console.error('Chapa webhook processing error:', err.message);
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      status: 'error',
      message: err.message,
    });
  }
};

/**
 * Returns authenticated customer's orders, sorted newest first.
 * Excludes unconfirmed 'Awaiting Payment' and failed checkout attempts by default.
 * GET /api/orders/my-orders
 */
const getMyOrders = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;
    const confirmedOnly = req.query.confirmedOnly === 'true';

    const filter = confirmedOnly
      ? {
        customer: req.user._id,
        $or: [{ isConfirmed: true }, { paymentStatus: 'paid' }],
      }
      : {
        customer: req.user._id,
        orderStatus: { $ne: 'Awaiting Payment' },
        paymentStatus: { $ne: 'failed' },
      };

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .select('-razorpaySignature')
        .populate('items.base')
        .populate('items.sauce')
        .populate('items.cheese')
        .populate('items.vegetables')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(filter),
    ]);

    return successResponse(
      res,
      {
        orders,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
      200,
    );
  } catch (err) {
    console.error('Error in getMyOrders:', err);
    return errorResponse(res, 'Failed to retrieve customer orders', 500);
  }
};

/**
 * Returns orderStatus and tracking summary for customer polling.
 * GET /api/orders/:orderId/status
 */
const getOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return errorResponse(res, 'Invalid order ID format', 400);
    }

    const order = await Order.findById(orderId)
      .populate('items.base')
      .populate('items.sauce')
      .populate('items.cheese')
      .populate('items.vegetables');

    if (!order) {
      return errorResponse(res, 'Order not found', 404);
    }

    if (order.customer.toString() !== req.user._id.toString()) {
      return errorResponse(res, 'Unauthorized: order belongs to another customer', 403);
    }

    return successResponse(
      res,
      {
        orderId: order._id,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        isConfirmed: Boolean(order.isConfirmed || order.paymentStatus === 'paid'),
        txRef: order.txRef || null,
        paymentReference: order.paymentReference || null,
        createdAt: order.createdAt,
        totalPrice: order.totalPrice,
        quantity: order.quantity || 1,
        deliveryDetails: order.deliveryDetails || { address: '', phone: '', notes: '' },
        currency: order.currency || 'ETB',
        items: order.items,
      },
      200,
    );
  } catch (err) {
    console.error('Error in getOrderStatus:', err);
    return errorResponse(res, 'Failed to retrieve order status', 500);
  }
};

module.exports = {
  createOrder,
  createChapaOrder: createOrder,
  retryPayment,
  verifyPayment,
  verifyPaymentByParam,
  handleChapaWebhook,
  getMyOrders,
  getOrderStatus,
};
