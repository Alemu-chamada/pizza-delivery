const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin.model');
const User = require('../models/User.model');
const InventoryItem = require('../models/InventoryItem.model');
const Order = require('../models/Order.model');
const PaymentAttempt = require('../models/PaymentAttempt.model');
const PizzaOption = require('../models/PizzaOption.model');
const { BCRYPT_SALT_ROUNDS, PASSWORD_MIN_LENGTH } = require('../config/constants');
const { signToken, sendTokenCookie } = require('../utils/jwt');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const VALID_ORDER_STATUSES = ['Order Received', 'In Kitchen', 'Sent to Delivery'];
const ORDER_STAGE_RANK = {
  'Order Received': 0,
  'In Kitchen': 1,
  'Sent to Delivery': 2,
};
const VALID_CATEGORIES = ['base', 'sauce', 'cheese', 'vegetable'];

const CONFIRMED_ORDER_MATCH = {
  $or: [{ isConfirmed: true }, { paymentStatus: 'paid' }],
};

/**
 * Admin Controller
 * Provides dashboard analytics, confirmed order management, menu & inventory CRUD,
 * customer oversight, Chapa payment audit logs, notifications, and admin settings.
 */

/**
 * Retrieve aggregated dashboard metrics, analytics series, recent activity, and alerts.
 * Revenue and order counts strictly include verified paid orders only.
 * GET /api/admin/dashboard
 */
const getDashboardSummary = async (req, res) => {
  try {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const fourteenDaysAgo = new Date(startOfToday);
    fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 13);

    const [
      confirmedOrders,
      totalCustomers,
      inventoryItems,
      recentCustomers,
      recentPaymentEvents,
    ] = await Promise.all([
      Order.find({ paymentStatus: 'paid' })
        .select('-razorpaySignature')
        .populate('customer', 'name email')
        .populate('items.base', 'name category')
        .populate('items.sauce', 'name category')
        .populate('items.cheese', 'name category')
        .populate('items.vegetables', 'name category')
        .sort({ createdAt: -1 }),
      User.countDocuments(),
      InventoryItem.find().populate('linkedPizzaOption').sort({ currentStock: 1 }),
      User.find()
        .select('name email authProvider isVerified createdAt')
        .sort({ createdAt: -1 })
        .limit(5),
      PaymentAttempt.find()
        .populate('customer', 'name email')
        .sort({ createdAt: -1 })
        .limit(10),
    ]);

    const totalOrders = confirmedOrders.length;
    const todaysOrders = confirmedOrders.filter(
      (o) => new Date(o.paidAt || o.createdAt) >= startOfToday,
    ).length;
    const totalRevenue = confirmedOrders.reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0);
    const pendingOrders = confirmedOrders.filter(
      (o) => o.orderStatus === 'Order Received' || o.orderStatus === 'In Kitchen',
    ).length;
    const completedOrders = confirmedOrders.filter(
      (o) => o.orderStatus === 'Sent to Delivery',
    ).length;

    const lowStockItems = inventoryItems
      .filter((item) => item.currentStock < item.lowStockThreshold)
      .map((item) => ({
        ...(item.toObject ? item.toObject() : item),
        isLowStock: true,
      }));

    // Daily revenue & orders series for last 14 days (verified paid orders only)
    const dailyMap = new Map();
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(fourteenDaysAgo);
      d.setDate(d.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, revenue: 0, orders: 0 });
    }

    const optionCountMap = new Map();
    const statusCounts = {
      'Order Received': 0,
      'In Kitchen': 0,
      'Sent to Delivery': 0,
    };

    confirmedOrders.forEach((order) => {
      if (statusCounts[order.orderStatus] !== undefined) {
        statusCounts[order.orderStatus] += 1;
      }

      const dayKey = new Date(order.paidAt || order.createdAt).toISOString().slice(0, 10);
      if (dailyMap.has(dayKey)) {
        const entry = dailyMap.get(dayKey);
        entry.revenue += Number(order.totalPrice) || 0;
        entry.orders += 1;
      }

      const qty = Math.max(1, Number(order.quantity) || 1);
      const opts = [
        order.items?.base,
        order.items?.sauce,
        order.items?.cheese,
        ...(order.items?.vegetables || []),
      ].filter(Boolean);

      opts.forEach((opt) => {
        if (!opt._id) return;
        const idStr = opt._id.toString();
        const existing = optionCountMap.get(idStr) || {
          _id: idStr,
          name: opt.name || 'Option',
          category: opt.category || 'option',
          count: 0,
        };
        existing.count += qty;
        optionCountMap.set(idStr, existing);
      });
    });

    const popularOptions = Array.from(optionCountMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // Build operational notifications feed
    const notifications = [];
    lowStockItems.forEach((item) => {
      notifications.push({
        id: `low-stock-${item._id}`,
        type: 'low_stock',
        severity: item.currentStock === 0 ? 'danger' : 'warning',
        title: item.currentStock === 0 ? `Out of stock: ${item.name}` : `Low stock: ${item.name}`,
        message: `${item.currentStock} ${item.unit || 'units'} remaining (threshold ${item.lowStockThreshold})`,
        createdAt: item.updatedAt || new Date(),
      });
    });

    confirmedOrders.slice(0, 4).forEach((order) => {
      notifications.push({
        id: `order-${order._id}`,
        type: 'confirmed_order',
        severity: 'success',
        title: `Confirmed order #${order._id.toString().slice(-6).toUpperCase()}`,
        message: `${order.customer?.name || 'Customer'} · ${Number(order.totalPrice).toFixed(2)} ETB (${order.orderStatus})`,
        createdAt: order.paidAt || order.createdAt,
      });
    });

    recentPaymentEvents
      .filter((p) => p.status === 'failed' || p.status === 'cancelled' || p.verificationState === 'verification_error')
      .slice(0, 5)
      .forEach((p) => {
        notifications.push({
          id: `pay-${p._id}`,
          type: p.verificationState === 'verification_error' ? 'verification_issue' : 'failed_payment',
          severity: 'danger',
          title: p.verificationState === 'verification_error'
            ? `Verification issue (${p.txRef})`
            : `Payment ${p.status} (${p.txRef})`,
          message: p.failureReason || `${p.customer?.name || 'Customer'} · ${Number(p.amount).toFixed(2)} ETB`,
          createdAt: p.updatedAt || p.createdAt,
        });
      });

    notifications.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return successResponse(
      res,
      {
        summary: {
          totalOrders,
          todaysOrders,
          totalRevenue,
          pendingOrders,
          completedOrders,
          totalCustomers,
          lowStockCount: lowStockItems.length,
          totalInventoryItems: inventoryItems.length,
        },
        analytics: {
          revenueOverTime: Array.from(dailyMap.values()),
          popularOptions,
          orderStatusDistribution: Object.entries(statusCounts).map(([status, count]) => ({
            status,
            count,
          })),
        },
        recentActivity: {
          recentOrders: confirmedOrders.slice(0, 6),
          recentCustomers,
          lowStockItems,
          recentPaymentEvents,
        },
        notifications: notifications.slice(0, 15),
      },
      200,
    );
  } catch (error) {
    console.error('Error in getDashboardSummary:', error);
    return errorResponse(res, 'Failed to load admin dashboard summary', 500);
  }
};

/**
 * Retrieve all inventory items with linked pizza option details and low-stock indicators.
 * GET /api/admin/inventory
 */
const getInventory = async (req, res) => {
  try {
    const items = await InventoryItem.find()
      .populate('linkedPizzaOption')
      .sort({ category: 1, name: 1 });

    const formattedItems = items.map((item) => {
      const isLowStock = item.currentStock < item.lowStockThreshold;
      const doc = item.toObject ? item.toObject() : item;
      return {
        ...doc,
        isLowStock,
      };
    });

    const lowStockCount = formattedItems.filter((i) => i.isLowStock).length;

    return successResponse(
      res,
      {
        inventory: formattedItems,
        items: formattedItems,
        count: formattedItems.length,
        lowStockCount,
      },
      200,
    );
  } catch (error) {
    console.error('Error in getInventory:', error);
    return errorResponse(res, 'Failed to retrieve inventory items', 500);
  }
};

/**
 * Manually update the stock quantity, record stock additions, or adjust threshold/unit.
 * PATCH /api/admin/inventory/:itemId
 * Body: { currentStock?: Number, addStock?: Number, lowStockThreshold?: Number, unit?: String }
 */
const updateInventoryItem = async (req, res) => {
  try {
    const { itemId } = req.params;
    const {
      currentStock,
      addStock,
      lowStockThreshold,
      unit,
    } = req.body;

    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      return errorResponse(res, 'Invalid inventory item ID format', 400);
    }

    const item = await InventoryItem.findById(itemId);
    if (!item) {
      return errorResponse(res, 'Inventory item not found', 404);
    }

    const hasCurrentStock = currentStock !== undefined && currentStock !== null && currentStock !== '';
    const hasAddStock = addStock !== undefined && addStock !== null && addStock !== '';
    const hasThreshold = lowStockThreshold !== undefined && lowStockThreshold !== null && lowStockThreshold !== '';
    const hasUnit = unit !== undefined && typeof unit === 'string' && unit.trim() !== '';

    if (!hasCurrentStock && !hasAddStock && !hasThreshold && !hasUnit) {
      return errorResponse(res, 'currentStock is required in request body', 400);
    }

    if (hasCurrentStock) {
      const stockNum = Number(currentStock);
      if (!Number.isFinite(stockNum) || Number.isNaN(stockNum) || stockNum < 0) {
        return errorResponse(res, 'currentStock must be a non-negative number', 400);
      }
      item.currentStock = stockNum;
    }

    if (hasAddStock) {
      const addNum = Number(addStock);
      if (!Number.isFinite(addNum) || Number.isNaN(addNum) || addNum <= 0) {
        return errorResponse(res, 'addStock must be a positive number', 400);
      }
      item.currentStock = Number(item.currentStock || 0) + addNum;
    }

    if (hasThreshold) {
      const thresholdNum = Number(lowStockThreshold);
      if (!Number.isFinite(thresholdNum) || Number.isNaN(thresholdNum) || thresholdNum < 0) {
        return errorResponse(res, 'lowStockThreshold must be a non-negative number', 400);
      }
      item.lowStockThreshold = thresholdNum;
    }

    if (hasUnit) {
      item.unit = unit.trim().slice(0, 30);
    }

    if (item.currentStock >= item.lowStockThreshold) {
      item.lastLowStockAlertAt = null;
    }
    item.updatedAt = new Date();
    await item.save();

    await item.populate('linkedPizzaOption');

    const isLowStock = item.currentStock < item.lowStockThreshold;
    const itemData = {
      ...(item.toObject ? item.toObject() : item),
      isLowStock,
    };

    return successResponse(
      res,
      {
        item: itemData,
        inventoryItem: itemData,
        isLowStock,
      },
      200,
      'Inventory stock updated successfully',
    );
  } catch (error) {
    console.error('Error in updateInventoryItem:', error);
    return errorResponse(res, 'Failed to update inventory stock', 500);
  }
};

/**
 * Retrieve confirmed customer orders (by default), sorted newest first,
 * with search (order ID / customer), date range, orderStatus, and paymentStatus filters.
 * Pending and failed checkout attempts are excluded from confirmed customer orders.
 * GET /api/admin/orders
 */
const getAllOrders = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.status && VALID_ORDER_STATUSES.includes(req.query.status)) {
      filter.orderStatus = req.query.status;
    }

    if (req.query.paymentStatus && ['pending', 'paid', 'failed'].includes(req.query.paymentStatus)) {
      filter.paymentStatus = req.query.paymentStatus;
    } else if (req.query.includeUnconfirmed !== 'true') {
      // Only confirmed/paid orders appear in admin order management by default
      Object.assign(filter, CONFIRMED_ORDER_MATCH);
      filter.orderStatus = filter.orderStatus || { $ne: 'Awaiting Payment' };
    }

    if (req.query.dateFrom || req.query.dateTo) {
      filter.createdAt = {};
      if (req.query.dateFrom) {
        const fromDate = new Date(req.query.dateFrom);
        if (!Number.isNaN(fromDate.getTime())) {
          filter.createdAt.$gte = fromDate;
        }
      }
      if (req.query.dateTo) {
        const toDate = new Date(req.query.dateTo);
        if (!Number.isNaN(toDate.getTime())) {
          toDate.setHours(23, 59, 59, 999);
          filter.createdAt.$lte = toDate;
        }
      }
      if (Object.keys(filter.createdAt).length === 0) {
        delete filter.createdAt;
      }
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const orClauses = [];
      if (mongoose.Types.ObjectId.isValid(search)) {
        orClauses.push({ _id: search });
      }
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      orClauses.push({ txRef: regex }, { paymentReference: regex });

      const matchingUsers = await User.find({
        $or: [{ name: regex }, { email: regex }],
      }).select('_id');
      if (matchingUsers.length > 0) {
        orClauses.push({ customer: { $in: matchingUsers.map((u) => u._id) } });
      }
      filter.$and = [...(filter.$and || []), { $or: orClauses }];
    }

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .select('-razorpaySignature')
        .populate('customer', 'name email')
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
        count: orders.length,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
      200,
    );
  } catch (error) {
    console.error('Error in getAllOrders:', error);
    return errorResponse(res, 'Failed to retrieve orders', 500);
  }
};

/**
 * Update orderStatus through lifecycle: Order Received -> In Kitchen -> Sent to Delivery.
 * Rejects status advancement on unpaid orders and rejects backwards transitions.
 * PATCH /api/admin/orders/:orderId/status
 */
const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const status = req.body.status || req.body.orderStatus;

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return errorResponse(res, 'Invalid order ID format', 400);
    }

    if (!status || typeof status !== 'string' || !VALID_ORDER_STATUSES.includes(status.trim())) {
      return errorResponse(
        res,
        `Invalid status. Must be one of: ${VALID_ORDER_STATUSES.join(', ')}`,
        400,
      );
    }

    const nextStatus = status.trim();
    const order = await Order.findById(orderId);
    if (!order) {
      return errorResponse(res, 'Order not found', 404);
    }

    if (order.paymentStatus !== 'paid') {
      return errorResponse(
        res,
        `Cannot update status for an unpaid order (current paymentStatus: ${order.paymentStatus})`,
        409,
      );
    }

    const currentRank = ORDER_STAGE_RANK[order.orderStatus] ?? -1;
    if (ORDER_STAGE_RANK[nextStatus] < currentRank) {
      return errorResponse(
        res,
        `Cannot move order status backwards from '${order.orderStatus}' to '${nextStatus}'`,
        400,
      );
    }

    order.orderStatus = nextStatus;
    order.updatedAt = new Date();
    await order.save();

    await order.populate('customer', 'name email');
    await order.populate('items.base');
    await order.populate('items.sauce');
    await order.populate('items.cheese');
    await order.populate('items.vegetables');

    return successResponse(
      res,
      {
        order,
      },
      200,
      `Order status updated to '${nextStatus}'`,
    );
  } catch (error) {
    console.error('Error in updateOrderStatus:', error);
    return errorResponse(res, 'Failed to update order status', 500);
  }
};

/**
 * Retrieve all pizza options (available and unavailable) with linked stock for admin management.
 * GET /api/admin/options
 */
const getAllOptionsAdmin = async (req, res) => {
  try {
    const [options, inventory] = await Promise.all([
      PizzaOption.find().sort({ category: 1, name: 1 }),
      InventoryItem.find(),
    ]);

    const invMap = new Map(
      inventory.map((inv) => [inv.linkedPizzaOption.toString(), inv]),
    );

    const enriched = options.map((opt) => {
      const doc = opt.toObject ? opt.toObject() : opt;
      const inv = invMap.get(opt._id.toString());
      return {
        ...doc,
        inventoryItemId: inv?._id || null,
        currentStock: inv?.currentStock ?? 0,
        lowStockThreshold: inv?.lowStockThreshold ?? 20,
        unit: inv?.unit || 'units',
      };
    });

    return successResponse(res, { options: enriched, count: enriched.length }, 200);
  } catch (error) {
    console.error('Error in getAllOptionsAdmin:', error);
    return errorResponse(res, 'Failed to retrieve pizza options', 500);
  }
};

/**
 * Create a new PizzaOption and matching linked InventoryItem.
 * POST /api/admin/options
 */
const createPizzaOption = async (req, res) => {
  try {
    const {
      category,
      name,
      description = '',
      basePrice,
      imageUrl = '/images/options/default-pizza.svg',
      isAvailable = true,
      currentStock = 50,
      lowStockThreshold = 20,
      unit = 'units',
    } = req.body;

    const normalizedCategory = typeof category === 'string' ? category.toLowerCase().trim() : '';
    if (!VALID_CATEGORIES.includes(normalizedCategory)) {
      return errorResponse(res, `Category must be one of: ${VALID_CATEGORIES.join(', ')}`, 400);
    }

    if (!name || typeof name !== 'string' || !name.trim()) {
      return errorResponse(res, 'Option name is required', 400);
    }

    const priceNum = Number(basePrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      return errorResponse(res, 'basePrice must be a non-negative number', 400);
    }

    const stockNum = Number(currentStock);
    const thresholdNum = Number(lowStockThreshold);
    const hasInvalidStock = !Number.isFinite(stockNum) || stockNum < 0;
    const hasInvalidThreshold = !Number.isFinite(thresholdNum) || thresholdNum < 0;
    if (hasInvalidStock || hasInvalidThreshold) {
      return errorResponse(res, 'Stock and threshold must be non-negative numbers', 400);
    }

    const option = await PizzaOption.create({
      category: normalizedCategory,
      name: name.trim(),
      description: String(description).trim(),
      basePrice: priceNum,
      imageUrl: String(imageUrl || '/images/options/default-pizza.svg').trim(),
      isAvailable: Boolean(isAvailable),
    });

    const inventoryItem = await InventoryItem.create({
      name: option.name,
      category: option.category,
      currentStock: stockNum,
      lowStockThreshold: thresholdNum,
      unit: String(unit || 'units').trim(),
      linkedPizzaOption: option._id,
    });

    return successResponse(
      res,
      { option, inventoryItem },
      201,
      'Pizza option created successfully',
    );
  } catch (error) {
    if (error.code === 11000) {
      return errorResponse(res, 'An option with this name already exists in this category', 409);
    }
    console.error('Error in createPizzaOption:', error);
    return errorResponse(res, 'Failed to create pizza option', 500);
  }
};

/**
 * Update an existing PizzaOption (category, price, availability, name, description, imageUrl).
 * PATCH /api/admin/options/:optionId
 */
const updatePizzaOption = async (req, res) => {
  try {
    const { optionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(optionId)) {
      return errorResponse(res, 'Invalid option ID format', 400);
    }

    const option = await PizzaOption.findById(optionId);
    if (!option) {
      return errorResponse(res, 'Pizza option not found', 404);
    }

    const {
      category,
      name,
      description,
      basePrice,
      imageUrl,
      isAvailable,
    } = req.body;

    if (category !== undefined) {
      const normalizedCat = typeof category === 'string' ? category.toLowerCase().trim() : '';
      if (!VALID_CATEGORIES.includes(normalizedCat)) {
        return errorResponse(res, `Category must be one of: ${VALID_CATEGORIES.join(', ')}`, 400);
      }
      option.category = normalizedCat;
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return errorResponse(res, 'Option name cannot be empty', 400);
      }
      option.name = name.trim();
    }
    if (description !== undefined) {
      option.description = String(description).trim();
    }
    if (basePrice !== undefined) {
      const priceNum = Number(basePrice);
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        return errorResponse(res, 'basePrice must be a non-negative number', 400);
      }
      option.basePrice = priceNum;
    }
    if (imageUrl !== undefined) {
      option.imageUrl = String(imageUrl).trim();
    }
    if (isAvailable !== undefined) {
      option.isAvailable = Boolean(isAvailable);
    }

    await option.save();

    if (name !== undefined || category !== undefined) {
      await InventoryItem.updateOne(
        { linkedPizzaOption: option._id },
        { $set: { name: option.name, category: option.category, updatedAt: new Date() } },
      );
    }

    return successResponse(res, { option }, 200, 'Pizza option updated successfully');
  } catch (error) {
    if (error.code === 11000) {
      return errorResponse(res, 'An option with this name already exists in this category', 409);
    }
    console.error('Error in updatePizzaOption:', error);
    return errorResponse(res, 'Failed to update pizza option', 500);
  }
};

/**
 * Delete a PizzaOption if not referenced by existing orders.
 * DELETE /api/admin/options/:optionId
 */
const deletePizzaOption = async (req, res) => {
  try {
    const { optionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(optionId)) {
      return errorResponse(res, 'Invalid option ID format', 400);
    }

    const referencedOrder = await Order.exists({
      $or: [
        { 'items.base': optionId },
        { 'items.sauce': optionId },
        { 'items.cheese': optionId },
        { 'items.vegetables': optionId },
      ],
    });

    if (referencedOrder) {
      return errorResponse(
        res,
        'Cannot delete option referenced by existing orders. Mark it unavailable instead.',
        409,
      );
    }

    const deleted = await PizzaOption.findByIdAndDelete(optionId);
    if (!deleted) {
      return errorResponse(res, 'Pizza option not found', 404);
    }

    await InventoryItem.deleteOne({ linkedPizzaOption: optionId });

    return successResponse(res, {}, 200, 'Pizza option deleted successfully');
  } catch (error) {
    console.error('Error in deletePizzaOption:', error);
    return errorResponse(res, 'Failed to delete pizza option', 500);
  }
};

/**
 * Retrieve safe customer directory with confirmed order counts and verified spending.
 * Never exposes passwordHash, tokens, or auth secrets.
 * GET /api/admin/customers
 */
const getCustomers = async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const filter = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const [users, paidAgg] = await Promise.all([
      User.find(filter)
        .select('name email authProvider isVerified role createdAt')
        .sort({ createdAt: -1 }),
      Order.aggregate([
        { $match: { paymentStatus: 'paid' } },
        {
          $group: {
            _id: '$customer',
            totalOrders: { $sum: 1 },
            totalSpent: { $sum: '$totalPrice' },
            lastOrderAt: { $max: '$createdAt' },
          },
        },
      ]),
    ]);

    const statsMap = new Map(
      paidAgg.map((row) => [row._id.toString(), row]),
    );

    const customers = users.map((u) => {
      const stats = statsMap.get(u._id.toString());
      return {
        _id: u._id,
        name: u.name,
        email: u.email,
        authProvider: u.authProvider,
        isVerified: u.isVerified,
        createdAt: u.createdAt,
        totalOrders: stats?.totalOrders || 0,
        totalSpent: stats?.totalSpent || 0,
        lastOrderAt: stats?.lastOrderAt || null,
      };
    });

    return successResponse(res, { customers, count: customers.length }, 200);
  } catch (error) {
    console.error('Error in getCustomers:', error);
    return errorResponse(res, 'Failed to retrieve customers', 500);
  }
};

/**
 * Retrieve single customer details and confirmed order history.
 * GET /api/admin/customers/:customerId
 */
const getCustomerDetails = async (req, res) => {
  try {
    const { customerId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(customerId)) {
      return errorResponse(res, 'Invalid customer ID format', 400);
    }

    const customer = await User.findById(customerId)
      .select('name email authProvider isVerified role createdAt');
    if (!customer) {
      return errorResponse(res, 'Customer not found', 404);
    }

    const [orders, attempts] = await Promise.all([
      Order.find({ customer: customer._id, paymentStatus: 'paid' })
        .select('-razorpaySignature')
        .populate('items.base', 'name')
        .populate('items.sauce', 'name')
        .populate('items.cheese', 'name')
        .populate('items.vegetables', 'name')
        .sort({ createdAt: -1 }),
      PaymentAttempt.find({ customer: customer._id })
        .sort({ createdAt: -1 })
        .limit(20),
    ]);

    const totalSpent = orders.reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0);

    return successResponse(
      res,
      {
        customer: {
          _id: customer._id,
          name: customer.name,
          email: customer.email,
          authProvider: customer.authProvider,
          isVerified: customer.isVerified,
          createdAt: customer.createdAt,
          totalOrders: orders.length,
          totalSpent,
        },
        orders,
        paymentAttempts: attempts,
      },
      200,
    );
  } catch (error) {
    console.error('Error in getCustomerDetails:', error);
    return errorResponse(res, 'Failed to retrieve customer details', 500);
  }
};

/**
 * Retrieve payment attempts and transactions for admin audit and revenue verification.
 * Verified revenue strictly sums successful paid payments only.
 * GET /api/admin/payments
 */
const getPayments = async (req, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.toLowerCase().trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const attemptQuery = {};
    if (statusFilter === 'paid' || statusFilter === 'successful') {
      attemptQuery.status = 'paid';
    } else if (statusFilter === 'pending') {
      attemptQuery.status = 'pending';
    } else if (statusFilter === 'failed') {
      attemptQuery.status = { $in: ['failed', 'cancelled'] };
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const orClauses = [{ txRef: regex }, { providerReference: regex }];
      if (mongoose.Types.ObjectId.isValid(search)) {
        orClauses.push({ order: search }, { _id: search });
      }
      const matchingUsers = await User.find({
        $or: [{ name: regex }, { email: regex }],
      }).select('_id');
      if (matchingUsers.length > 0) {
        orClauses.push({ customer: { $in: matchingUsers.map((u) => u._id) } });
      }
      attemptQuery.$or = orClauses;
    }

    const legacyStatusFilter = {};
    if (statusFilter === 'paid' || statusFilter === 'successful') {
      legacyStatusFilter.paymentStatus = 'paid';
    } else if (statusFilter === 'pending') {
      legacyStatusFilter.paymentStatus = 'pending';
    } else if (statusFilter === 'failed') {
      legacyStatusFilter.paymentStatus = 'failed';
    }

    const [attempts, allAttemptsSummary, legacyOrdersWithoutAttempt] = await Promise.all([
      PaymentAttempt.find(attemptQuery)
        .populate('customer', 'name email')
        .populate('order', 'orderStatus isConfirmed paymentStatus totalPrice')
        .sort({ createdAt: -1 })
        .limit(200),
      PaymentAttempt.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ]),
      Order.find({
        latestAttemptId: null,
        ...legacyStatusFilter,
      })
        .select('-razorpaySignature')
        .populate('customer', 'name email')
        .sort({ createdAt: -1 })
        .limit(50),
    ]);

    const mappedAttempts = attempts.map((a) => ({
      _id: a._id,
      txRef: a.txRef,
      providerReference: a.providerReference,
      orderId: a.order?._id || a.order || null,
      orderStatus: a.order?.orderStatus || null,
      isConfirmed: Boolean(a.order?.isConfirmed),
      customer: a.customer || null,
      amount: a.amount,
      currency: a.currency || 'ETB',
      status: a.status,
      verificationState: a.verificationState,
      attemptNumber: a.attemptNumber || 1,
      failureReason: a.failureReason || '',
      verifiedAt: a.verifiedAt,
      createdAt: a.createdAt,
    }));

    // Merge legacy orders that have no PaymentAttempt record (e.g., seeded/legacy docs)
    const seenOrderIds = new Set(
      mappedAttempts.map((a) => (a.orderId ? a.orderId.toString() : null)).filter(Boolean),
    );
    legacyOrdersWithoutAttempt.forEach((o) => {
      if (seenOrderIds.has(o._id.toString())) return;
      const matchesSearch = !search || (
        o._id.toString().includes(search)
        || (o.txRef || '').toLowerCase().includes(search.toLowerCase())
        || (o.customer?.name || '').toLowerCase().includes(search.toLowerCase())
        || (o.customer?.email || '').toLowerCase().includes(search.toLowerCase())
      );
      if (!matchesSearch) return;
      mappedAttempts.push({
        _id: `order-${o._id}`,
        txRef: o.txRef || o.razorpayOrderId || `ORDER-${o._id.toString().slice(-6)}`,
        providerReference: o.paymentReference || o.razorpayPaymentId || null,
        orderId: o._id,
        orderStatus: o.orderStatus,
        isConfirmed: Boolean(o.isConfirmed || o.paymentStatus === 'paid'),
        customer: o.customer || null,
        amount: o.totalPrice,
        currency: o.currency || 'ETB',
        status: o.paymentStatus,
        verificationState: o.paymentStatus === 'paid' ? 'verified' : o.paymentStatus,
        attemptNumber: 1,
        failureReason: o.failureReason || '',
        verifiedAt: o.paidAt || null,
        createdAt: o.createdAt,
      });
    });

    mappedAttempts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    let verifiedRevenue = 0;
    let successfulCount = 0;
    let pendingCount = 0;
    let failedCount = 0;

    allAttemptsSummary.forEach((row) => {
      if (row._id === 'paid') {
        verifiedRevenue += Number(row.amount) || 0;
        successfulCount += row.count;
      } else if (row._id === 'pending') {
        pendingCount += row.count;
      } else if (row._id === 'failed' || row._id === 'cancelled') {
        failedCount += row.count;
      }
    });

    // Include legacy paid orders not linked to a PaymentAttempt in verified revenue summary
    const legacyPaidOrders = await Order.find({
      latestAttemptId: null,
      paymentStatus: 'paid',
    }).select('totalPrice');
    legacyPaidOrders.forEach((o) => {
      if (!seenOrderIds.has(o._id.toString())) {
        verifiedRevenue += Number(o.totalPrice) || 0;
        successfulCount += 1;
      }
    });

    return successResponse(
      res,
      {
        payments: mappedAttempts,
        summary: {
          verifiedRevenue,
          successfulCount,
          pendingCount,
          failedCount,
        },
      },
      200,
    );
  } catch (error) {
    console.error('Error in getPayments:', error);
    return errorResponse(res, 'Failed to retrieve payment transactions', 500);
  }
};

/**
 * Get authenticated admin profile and notification preferences.
 * GET /api/admin/profile
 */
const getAdminProfile = async (req, res) => {
  try {
    const admin = await Admin.findById(req.user._id).select('-passwordHash');
    if (!admin) {
      return errorResponse(res, 'Admin profile not found', 404);
    }

    return successResponse(
      res,
      {
        profile: {
          id: admin._id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          notificationPreferences: admin.notificationPreferences || {
            lowStockAlerts: true,
            newOrderAlerts: true,
            failedPaymentAlerts: true,
          },
          createdAt: admin.createdAt,
        },
      },
      200,
    );
  } catch (error) {
    console.error('Error in getAdminProfile:', error);
    return errorResponse(res, 'Failed to load admin profile', 500);
  }
};

/**
 * Update admin profile name, email, or notification preferences.
 * PATCH /api/admin/profile
 */
const updateAdminProfile = async (req, res) => {
  try {
    const admin = await Admin.findById(req.user._id);
    if (!admin) {
      return errorResponse(res, 'Admin profile not found', 404);
    }

    const { name, email, notificationPreferences } = req.body;
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return errorResponse(res, 'Admin name cannot be empty', 400);
      }
      admin.name = name.trim();
    }

    if (email !== undefined) {
      const normalizedEmail = String(email).toLowerCase().trim();
      if (!normalizedEmail || !/\S+@\S+\.\S+/.test(normalizedEmail)) {
        return errorResponse(res, 'Please enter a valid email address', 400);
      }
      if (normalizedEmail !== admin.email) {
        const existing = await Admin.findOne({ email: normalizedEmail });
        if (existing) {
          return errorResponse(res, 'An admin account with this email already exists', 409);
        }
        admin.email = normalizedEmail;
      }
    }

    if (notificationPreferences && typeof notificationPreferences === 'object') {
      admin.notificationPreferences = {
        lowStockAlerts: notificationPreferences.lowStockAlerts !== undefined
          ? Boolean(notificationPreferences.lowStockAlerts)
          : (admin.notificationPreferences?.lowStockAlerts ?? true),
        newOrderAlerts: notificationPreferences.newOrderAlerts !== undefined
          ? Boolean(notificationPreferences.newOrderAlerts)
          : (admin.notificationPreferences?.newOrderAlerts ?? true),
        failedPaymentAlerts: notificationPreferences.failedPaymentAlerts !== undefined
          ? Boolean(notificationPreferences.failedPaymentAlerts)
          : (admin.notificationPreferences?.failedPaymentAlerts ?? true),
      };
    }

    await admin.save();

    return successResponse(
      res,
      {
        profile: {
          id: admin._id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          notificationPreferences: admin.notificationPreferences,
          createdAt: admin.createdAt,
        },
      },
      200,
      'Admin profile updated successfully',
    );
  } catch (error) {
    console.error('Error in updateAdminProfile:', error);
    return errorResponse(res, 'Failed to update admin profile', 500);
  }
};

/**
 * Change authenticated admin password.
 * PATCH /api/admin/password
 */
const changeAdminPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return errorResponse(res, 'Current password and new password are required', 400);
    }
    if (String(newPassword).length < PASSWORD_MIN_LENGTH) {
      return errorResponse(
        res,
        `New password must be at least ${PASSWORD_MIN_LENGTH} characters`,
        400,
      );
    }

    const admin = await Admin.findById(req.user._id);
    if (!admin) {
      return errorResponse(res, 'Admin account not found', 404);
    }

    const isMatch = await admin.comparePassword(currentPassword);
    if (!isMatch) {
      return errorResponse(res, 'Current password is incorrect', 401);
    }

    admin.passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;
    await admin.save();

    const freshToken = signToken({
      id: admin._id,
      role: admin.role,
      tokenVersion: admin.tokenVersion,
    });
    sendTokenCookie(res, freshToken);

    return successResponse(res, {}, 200, 'Password updated successfully');
  } catch (error) {
    console.error('Error in changeAdminPassword:', error);
    return errorResponse(res, 'Failed to update admin password', 500);
  }
};

module.exports = {
  getDashboardSummary,
  getInventory,
  updateInventoryItem,
  getAllOrders,
  updateOrderStatus,
  getAllOptionsAdmin,
  createPizzaOption,
  updatePizzaOption,
  deletePizzaOption,
  getCustomers,
  getCustomerDetails,
  getPayments,
  getAdminProfile,
  updateAdminProfile,
  changeAdminPassword,
  VALID_ORDER_STATUSES,
};
