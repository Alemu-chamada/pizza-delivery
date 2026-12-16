const mongoose = require('mongoose');

/**
 * PaymentAttempt Mongoose Schema
 * Audit log for every Chapa payment initialization, retry, webhook, and verification outcome.
 * Keeps failed, cancelled, and pending payment attempts separate from confirmed customer orders.
 */
const paymentAttemptSchema = new mongoose.Schema({
  txRef: {
    type: String,
    required: [true, 'Transaction reference (txRef) is required'],
    unique: true,
    index: true,
    trim: true,
  },
  providerReference: {
    type: String,
    default: null,
    index: true,
  },
  order: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    default: null,
    index: true,
  },
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Customer ID is required'],
    index: true,
  },
  amount: {
    type: Number,
    required: true,
    min: [0, 'Amount cannot be negative'],
  },
  currency: {
    type: String,
    default: 'ETB',
    uppercase: true,
  },
  provider: {
    type: String,
    enum: ['chapa'],
    default: 'chapa',
  },
  apiVersion: {
    type: String,
    enum: ['v1', 'v2'],
    default: 'v1',
  },
  checkoutUrl: {
    type: String,
    default: '',
  },
  status: {
    type: String,
    enum: ['pending', 'paid', 'failed', 'cancelled'],
    default: 'pending',
    index: true,
  },
  verificationState: {
    type: String,
    enum: ['pending', 'verified', 'failed', 'verification_error'],
    default: 'pending',
  },
  gatewayCharge: {
    type: Number,
    default: 0,
  },
  failureReason: {
    type: String,
    default: '',
  },
  attemptNumber: {
    type: Number,
    default: 1,
    min: 1,
  },
  lastCheckedAt: {
    type: Date,
    default: null,
  },
  verifiedAt: {
    type: Date,
    default: null,
  },
  webhookEvents: [
    {
      event: { type: String, default: '' },
      status: { type: String, default: '' },
      rawTxRef: { type: String, default: '' },
      receivedAt: { type: Date, default: Date.now },
    },
  ],
  createdAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

const PaymentAttempt = mongoose.model('PaymentAttempt', paymentAttemptSchema);

module.exports = PaymentAttempt;
