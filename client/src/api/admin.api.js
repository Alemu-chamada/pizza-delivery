import api from './axios';

export const getInventory = async () => {
  const response = await api.get('/admin/inventory');
  return response.data;
};

export const updateInventoryItem = async (itemId, currentStock, lowStockThreshold) => {
  const payload = { currentStock: Number(currentStock) };
  if (lowStockThreshold !== undefined && lowStockThreshold !== '') {
    payload.lowStockThreshold = Number(lowStockThreshold);
  }
  const response = await api.patch(`/admin/inventory/${itemId}`, payload);
  return response.data;
};

export const getAllOrders = async ({ page = 1, limit = 50, status } = {}) => {
  const params = { page, limit };
  if (status && status !== 'All') {
    params.status = status;
  }
  const response = await api.get('/admin/orders', { params });
  return response.data;
};

export const updateOrderStatus = async (orderId, orderStatus) => {
  const response = await api.patch(`/admin/orders/${orderId}/status`, { orderStatus });
  return response.data;
};

export const getAdminOptions = async () => {
  const response = await api.get('/admin/options');
  return response.data;
};

export const createAdminOption = async (payload) => {
  const response = await api.post('/admin/options', payload);
  return response.data;
};

export const updateAdminOption = async (optionId, payload) => {
  const response = await api.patch(`/admin/options/${optionId}`, payload);
  return response.data;
};

export const deleteAdminOption = async (optionId) => {
  const response = await api.delete(`/admin/options/${optionId}`);
  return response.data;
};
