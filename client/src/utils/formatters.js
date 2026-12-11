/**
 * Shared formatting and status helpers for orders and payments.
 */

export const isPaidStatus = (status) => String(status || '').toLowerCase() === 'paid';

export const formatPaymentStatus = (status) => {
  const normalized = String(status || 'pending').toLowerCase();
  if (normalized === 'paid') return 'Paid';
  if (normalized === 'failed') return 'Failed';
  if (normalized === 'refunded') return 'Refunded';
  return 'Pending';
};

export const getPaymentTone = (status) => {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'paid') return 'success';
  if (normalized === 'failed') return 'danger';
  return 'neutral';
};

export const getOrderStatusTone = (status) => {
  switch (status) {
    case 'Sent to Delivery':
      return 'success';
    case 'In Kitchen':
      return 'warning';
    case 'Order Received':
      return 'info';
    case 'Cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
};
