const mongoose = require('mongoose');

/**
 * Order Mongoose Schema
 * Stores customer pizza orders, server-computed pricing in ETB,
 * payment provider identifiers (Chapa), payment status, and order lifecycle states.
 */
const orderSchema = new mongoose.Schema({
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Customer ID is required'],
    index: true,
  },
  items: {
    base: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PizzaOption',
      required: [true, 'Base option is required'],
    },
    sauce: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PizzaOption',
      required: [true, 'Sauce option is required'],
    },
    cheese: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PizzaOption',
      required: [true, 'Cheese option is required'],
    },
    vegetables: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'PizzaOption',
      },
    ],
  },
  totalPrice: {
    type: Number,
    required: [true, 'Total price is required'],
    min: [0, 'Total price cannot be negative'],
  },
  quantity: {
    type: Number,
    default: 1,
    min: [1, 'Quantity must be at least 1'],
    max: [20, 'Maximum 20 pizzas per order'],
  },
  deliveryDetails: {
    address: {
      type: String,
      default: '',
      trim: true,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
  },
  currency: {
    type: String,
    default: 'ETB',
  },
  orderStatus: {
    type: String,
    enum: ['Awaiting Payment', 'Order Received', 'In Kitchen', 'Sent to Delivery'],
    default: 'Awaiting Payment',
  },
  isConfirmed: {
    type: Boolean,
    default: false,
    index: true,
  },
  confirmedAt: {
    type: Date,
    default: null,
  },
  inventoryDeducted: {
    type: Boolean,
    default: false,
  },
  inventoryDeductedAt: {
    type: Date,
    default: null,
  },
  latestAttemptId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PaymentAttempt',
    default: null,
  },
  failureReason: {
    type: String,
    default: '',
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'paid', 'failed'],
    default: 'pending',
  },
  paymentProvider: {
    type: String,
    enum: ['chapa', 'razorpay'],
    default: 'chapa',
  },
  txRef: {
    type: String,
    unique: true,
    sparse: true,
    index: true,
  },
  paymentReference: {
    type: String,
    default: null,
  },
  paidAt: {
    type: Date,
    default: null,
  },
  // Backward compatibility fields for legacy records
  razorpayOrderId: {
    type: String,
    default: undefined,
  },
  razorpayPaymentId: {
    type: String,
    default: null,
  },
  razorpaySignature: {
    type: String,
    default: null,
    select: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

const Order = mongoose.model('Order', orderSchema);

module.exports = Order;
