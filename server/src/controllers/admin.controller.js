const mongoose = require('mongoose');
const InventoryItem = require('../models/InventoryItem.model');
const Order = require('../models/Order.model');
const PizzaOption = require('../models/PizzaOption.model');
const { successResponse, errorResponse } = require('../utils/apiResponse');

const VALID_ORDER_STATUSES = ['Order Received', 'In Kitchen', 'Sent to Delivery'];
const ORDER_STAGE_RANK = {
  'Order Received': 0,
  'In Kitchen': 1,
  'Sent to Delivery': 2,
};
const VALID_CATEGORIES = ['base', 'sauce', 'cheese', 'vegetable'];

/**
 * Admin Controller
 * Provides administrative inventory oversight, manual stock & threshold adjustment,
 * pizza option management, customer order tracking, and guarded order status transitions.
 */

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
 * Manually update the stock quantity (and optionally lowStockThreshold) of an inventory item.
 * PATCH /api/admin/inventory/:itemId
 * Request Body: { currentStock: Number, lowStockThreshold?: Number }
 */
const updateInventoryItem = async (req, res) => {
  try {
    const { itemId } = req.params;
    const { currentStock, lowStockThreshold } = req.body;

    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      return errorResponse(res, 'Invalid inventory item ID format', 400);
    }

    if (currentStock === undefined || currentStock === null || currentStock === '') {
      return errorResponse(res, 'currentStock is required in request body', 400);
    }

    const stockNum = Number(currentStock);
    if (!Number.isFinite(stockNum) || Number.isNaN(stockNum) || stockNum < 0) {
      return errorResponse(res, 'currentStock must be a non-negative number', 400);
    }

    let thresholdNum;
    if (lowStockThreshold !== undefined && lowStockThreshold !== null && lowStockThreshold !== '') {
      thresholdNum = Number(lowStockThreshold);
      if (!Number.isFinite(thresholdNum) || Number.isNaN(thresholdNum) || thresholdNum < 0) {
        return errorResponse(res, 'lowStockThreshold must be a non-negative number', 400);
      }
    }

    const item = await InventoryItem.findById(itemId);
    if (!item) {
      return errorResponse(res, 'Inventory item not found', 404);
    }

    item.currentStock = stockNum;
    if (thresholdNum !== undefined) {
      item.lowStockThreshold = thresholdNum;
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
 * Retrieve all customer orders, sorted newest first, with pagination and populated details.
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

    if (ORDER_STAGE_RANK[nextStatus] < ORDER_STAGE_RANK[order.orderStatus]) {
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
 * Update an existing PizzaOption (price, availability, name, description, imageUrl).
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
      name,
      description,
      basePrice,
      imageUrl,
      isAvailable,
    } = req.body;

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

    if (name !== undefined) {
      await InventoryItem.updateOne(
        { linkedPizzaOption: option._id },
        { $set: { name: option.name, updatedAt: new Date() } },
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

module.exports = {
  getInventory,
  updateInventoryItem,
  getAllOrders,
  updateOrderStatus,
  getAllOptionsAdmin,
  createPizzaOption,
  updatePizzaOption,
  deletePizzaOption,
  VALID_ORDER_STATUSES,
};
