const cron = require('node-cron');
const Admin = require('../models/Admin.model');
const InventoryItem = require('../models/InventoryItem.model');
const Order = require('../models/Order.model');
const PaymentAttempt = require('../models/PaymentAttempt.model');
const EmailService = require('../services/email.service');
const { LOW_STOCK_ALERT_COOLDOWN_MS, PENDING_ORDER_EXPIRY_MINUTES } = require('../config/constants');

let cronJobInstance = null;

/**
 * Executes a single low-stock inventory check.
 * Queries all inventory items where currentStock < lowStockThreshold,
 * respects per-item alert cooldown to prevent notification spam,
 * populates linked pizza options, and dispatches an aggregated alert email
 * to the administrator if any items need alerting.
 *
 * @returns {Promise<{ alerted: boolean, count: number, items: Array, error?: string }>}
 */
const checkLowStockAndAlert = async () => {
  try {
    const candidates = await InventoryItem.find({
      $expr: { $lt: ['$currentStock', '$lowStockThreshold'] },
    }).populate('linkedPizzaOption');

    const cooldownCutoff = new Date(Date.now() - LOW_STOCK_ALERT_COOLDOWN_MS);
    const lowStockItems = candidates.filter(
      (item) => item.currentStock < item.lowStockThreshold
        && (!item.lastLowStockAlertAt || item.lastLowStockAlertAt <= cooldownCutoff),
    );

    if (lowStockItems.length === 0) {
      return {
        alerted: false,
        count: 0,
        items: [],
      };
    }

    const adminCount = await Admin.countDocuments();
    if (adminCount > 0) {
      const enabledAdminExists = await Admin.exists({
        'notificationPreferences.lowStockAlerts': { $ne: false },
      });
      if (!enabledAdminExists) {
        return {
          alerted: false,
          count: 0,
          items: [],
        };
      }
    }

    // Dispatch aggregated low-stock email
    await EmailService.sendLowStockAlert(lowStockItems);

    // Stamp lastLowStockAlertAt to prevent repeated emails on subsequent cron ticks
    const alertedIds = lowStockItems.map((item) => item._id);
    await InventoryItem.updateMany(
      { _id: { $in: alertedIds } },
      { $set: { lastLowStockAlertAt: new Date() } },
    );

    return {
      alerted: true,
      count: lowStockItems.length,
      items: lowStockItems,
    };
  } catch (error) {
    // Errors in the scheduled job must be logged to console.error
    // and must not crash the server process
    console.error('[LowStockCheckJob] Error during scheduled inventory check:', error);
    return {
      alerted: false,
      count: 0,
      items: [],
      error: error.message,
    };
  }
};

/**
 * Expires abandoned pending orders older than PENDING_ORDER_EXPIRY_MINUTES.
 * @returns {Promise<{ expiredCount: number }>}
 */
const expireStalePendingOrders = async () => {
  try {
    const cutoff = new Date(Date.now() - PENDING_ORDER_EXPIRY_MINUTES * 60 * 1000);
    const [orderRes] = await Promise.all([
      Order.updateMany(
        {
          paymentStatus: 'pending',
          createdAt: { $lt: cutoff },
        },
        {
          $set: {
            paymentStatus: 'failed',
            isConfirmed: false,
            failureReason: 'Payment session expired',
            updatedAt: new Date(),
          },
        },
      ),
      PaymentAttempt.updateMany(
        {
          status: 'pending',
          createdAt: { $lt: cutoff },
        },
        {
          $set: {
            status: 'failed',
            verificationState: 'failed',
            failureReason: 'Payment session expired',
            updatedAt: new Date(),
          },
        },
      ),
    ]);
    return { expiredCount: orderRes.modifiedCount || 0 };
  } catch (error) {
    console.error('[PendingOrderExpiry] Error expiring stale orders:', error);
    return { expiredCount: 0, error: error.message };
  }
};

/**
 * Initializes the node-cron scheduled job.
 * Defaults to every 30 minutes ('*\/30 * * * *') per project_plan.md §10.5.
 * Guarantees singleton registration (prevents duplicate scheduler instances).
 *
 * @param {string} [customSchedule] - Optional cron expression override
 * @returns {object|null} node-cron ScheduledTask instance or null if skipped
 */
const initLowStockCron = (customSchedule) => {
  const schedule = customSchedule || process.env.CRON_SCHEDULE || '*/30 * * * *';

  if (!cron.validate(schedule)) {
    console.error(
      `[LowStockCheckJob] Invalid CRON_SCHEDULE expression: '${schedule}'. Cron job not started.`,
    );
    return null;
  }

  // Prevent duplicate cron registrations in the same application process
  if (cronJobInstance) {
    console.warn(
      '[LowStockCheckJob] Cron job already initialized. Skipping duplicate registration.',
    );
    return cronJobInstance;
  }

  cronJobInstance = cron.schedule(schedule, async () => {
    await checkLowStockAndAlert();
    await expireStalePendingOrders();
  });

  return cronJobInstance;
};

/**
 * Stops and destroys any active cron scheduler instance.
 * Useful for test suites and graceful application shutdown.
 */
const stopLowStockCron = () => {
  if (cronJobInstance) {
    cronJobInstance.stop();
    cronJobInstance = null;
  }
};

module.exports = {
  checkLowStockAndAlert,
  expireStalePendingOrders,
  initLowStockCron,
  stopLowStockCron,
};
