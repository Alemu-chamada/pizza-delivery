import api from './axios';

export const createOrder = async ({
  base,
  sauce,
  cheese,
  vegetables = [],
  quantity = 1,
  deliveryDetails = {},
}) => {
  const response = await api.post('/orders/create-order', {
    base,
    sauce,
    cheese,
    vegetables,
    quantity,
    deliveryDetails,
  });
  return response.data;
};

export const createChapaOrder = createOrder;

export const verifyPayment = async ({ txRef, orderId } = {}) => {
  const response = await api.post('/orders/verify-payment', {
    txRef,
    orderId,
  });
  return response.data;
};

export const getMyOrders = async ({ page = 1, limit = 50 } = {}) => {
  const response = await api.get('/orders/my-orders', {
    params: { page, limit },
  });
  return response.data;
};

export const getOrderStatus = async (orderId) => {
  const response = await api.get(`/orders/${orderId}/status`);
  return response.data;
};
