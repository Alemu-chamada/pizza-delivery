const express = require('express');
const requireAuth = require('../middleware/auth.middleware');
const { requireAdmin } = require('../middleware/role.middleware');
const {
  getInventory,
  updateInventoryItem,
  getAllOrders,
  updateOrderStatus,
  getAllOptionsAdmin,
  createPizzaOption,
  updatePizzaOption,
  deletePizzaOption,
} = require('../controllers/admin.controller');

const router = express.Router();

/**
 * All admin routes require authentication and an active admin role.
 * Customer JWTs and unauthenticated requests are strictly rejected.
 */
router.use(requireAuth, requireAdmin);

// Inventory routes
router.get('/inventory', getInventory);
router.patch('/inventory/:itemId', updateInventoryItem);

// Order management routes
router.get('/orders', getAllOrders);
router.patch('/orders/:orderId/status', updateOrderStatus);

// Pizza options management routes
router.get('/options', getAllOptionsAdmin);
router.post('/options', createPizzaOption);
router.patch('/options/:optionId', updatePizzaOption);
router.delete('/options/:optionId', deletePizzaOption);

module.exports = router;
