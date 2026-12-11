const InventoryItem = require('../models/InventoryItem.model');
const PizzaOption = require('../models/PizzaOption.model');
const EmailService = require('./email.service');

/**
 * Inventory Service
 * Manages stock availability checks and atomic stock decrements.
 * Plan Reference: project_plan.md §7.3, §9.5, §9.7, §10.3, §18 C4
 */

/**
 * Checks if sufficient stock (currentStock >= quantity) exists for all requested pizza option IDs.
 * @param {Array<string|mongoose.Types.ObjectId>} optionIds - Array of PizzaOption ObjectIds.
 * @param {number} [quantity=1] - Quantity of pizzas in the order.
 * @returns {Promise<{ available: boolean, missingItem?: string }>}
 */
const checkStock = async (optionIds, quantity = 1) => {
  const requiredQty = Math.max(1, Number(quantity) || 1);
  if (!optionIds || optionIds.length === 0) {
    return { available: true };
  }

  const inventoryItems = await InventoryItem.find({
    linkedPizzaOption: { $in: optionIds },
  });

  const inventoryMap = new Map();
  inventoryItems.forEach((item) => {
    inventoryMap.set(item.linkedPizzaOption.toString(), item);
  });

  for (let i = 0; i < optionIds.length; i += 1) {
    const idStr = optionIds[i].toString();
    const invItem = inventoryMap.get(idStr);

    if (!invItem) {
      // eslint-disable-next-line no-await-in-loop
      const option = await PizzaOption.findById(idStr);
      return {
        available: false,
        missingItem: option ? option.name : idStr,
      };
    }

    if (invItem.currentStock < requiredQty) {
      return {
        available: false,
        missingItem: invItem.name,
      };
    }
  }

  return { available: true };
};

/**
 * Decrements currentStock by quantity for each option in optionIds.
 * Guards against negative stock using conditional query { currentStock: { $gte: requiredQty } }.
 * In transaction mode (session !== null), throws on failure to trigger rollback.
 * In fallback mode (session === null), logs compensating alert and notifies admin per §9.7.
 * @param {Array<string|mongoose.Types.ObjectId>} optionIds - Distinct PizzaOption ObjectIds.
 * @param {mongoose.ClientSession|null} session - Active Mongoose transaction session (or null).
 * @param {string|mongoose.Types.ObjectId|null} orderId - Confirmed Order ID for fallback tracing.
 * @param {number} [quantity=1] - Units to decrement per ingredient.
 * @returns {Promise<Array<Object>>} Array of updated InventoryItem documents.
 */
const decrementStock = async (optionIds, session = null, orderId = null, quantity = 1) => {
  const requiredQty = Math.max(1, Number(quantity) || 1);
  if (!optionIds || optionIds.length === 0) {
    return [];
  }

  const updatedItems = [];
  const queryOptions = { returnDocument: 'after' };
  if (session) {
    queryOptions.session = session;
  }

  for (let i = 0; i < optionIds.length; i += 1) {
    const optionId = optionIds[i];

    // eslint-disable-next-line no-await-in-loop
    const updated = await InventoryItem.findOneAndUpdate(
      {
        linkedPizzaOption: optionId,
        currentStock: { $gte: requiredQty },
      },
      {
        $inc: { currentStock: -requiredQty },
        $set: { updatedAt: new Date() },
      },
      queryOptions,
    );

    if (!updated) {
      const errorMsg = `Insufficient stock or ingredient not found for option ${optionId}`;
      if (session) {
        throw new Error(errorMsg);
      } else {
        console.error(
          `[COMPENSATING FALLBACK] Failed to decrement inventory for option ${optionId} on confirmed order ${orderId || 'unknown'}: ${errorMsg}`,
        );
        try {
          // eslint-disable-next-line no-await-in-loop
          await EmailService.sendInventoryFailureAlert({
            orderId: orderId || 'unknown',
            optionId,
            reason: errorMsg,
          });
        } catch (emailErr) {
          console.error('[COMPENSATING FALLBACK] Failed to send admin email alert:', emailErr.message);
        }
      }
    } else {
      updatedItems.push(updated);
    }
  }

  return updatedItems;
};

module.exports = {
  checkStock,
  decrementStock,
};
