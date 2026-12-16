const express = require('express');
const requireAuth = require('../middleware/auth.middleware');
const { requireAdmin } = require('../middleware/role.middleware');
const asyncHandler = require('../utils/asyncHandler');
const {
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
} = require('../controllers/admin.controller');

const router = express.Router();

/**
 * All admin routes require authentication and an active admin role.
 * Customer JWTs and unauthenticated requests are strictly rejected.
 */
router.use(requireAuth, requireAdmin);

// Dashboard analytics & notifications
router.get('/dashboard', asyncHandler(getDashboardSummary));

// Inventory routes
router.get('/inventory', asyncHandler(getInventory));
router.patch('/inventory/:itemId', asyncHandler(updateInventoryItem));

// Order management routes
router.get('/orders', asyncHandler(getAllOrders));
router.patch('/orders/:orderId/status', asyncHandler(updateOrderStatus));

// Pizza options / menu management routes
router.get('/options', asyncHandler(getAllOptionsAdmin));
router.post('/options', asyncHandler(createPizzaOption));
router.patch('/options/:optionId', asyncHandler(updatePizzaOption));
router.delete('/options/:optionId', asyncHandler(deletePizzaOption));

// Customer management routes
router.get('/customers', asyncHandler(getCustomers));
router.get('/customers/:customerId', asyncHandler(getCustomerDetails));

// Payment audit routes
router.get('/payments', asyncHandler(getPayments));

// Admin profile & security settings
router.get('/profile', asyncHandler(getAdminProfile));
router.patch('/profile', asyncHandler(updateAdminProfile));
router.patch('/password', asyncHandler(changeAdminPassword));

module.exports = router;
