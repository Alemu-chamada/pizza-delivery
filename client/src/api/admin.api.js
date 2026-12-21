import api from './axios';

export const getDashboardSummary = async () => {
  const response = await api.get('/admin/dashboard');
  return response.data;
};

export const getInventory = async () => {
  const response = await api.get('/admin/inventory');
  return response.data;
};

export const updateInventoryItem = async (itemId, payloadOrStock, lowStockThreshold) => {
  let payload;
  if (payloadOrStock && typeof payloadOrStock === 'object') {
    payload = payloadOrStock;
  } else {
    payload = { currentStock: Number(payloadOrStock) };
    if (lowStockThreshold !== undefined && lowStockThreshold !== '') {
      payload.lowStockThreshold = Number(lowStockThreshold);
    }
  }
  const response = await api.patch(`/admin/inventory/${itemId}`, payload);
  return response.data;
};

export const getAllOrders = async ({
  page = 1,
  limit = 50,
  status,
  paymentStatus,
  search,
  dateFrom,
  dateTo,
} = {}) => {
  const params = { page, limit };
  if (status && status !== 'All') {
    params.status = status;
  }
  if (paymentStatus && paymentStatus !== 'All') {
    params.paymentStatus = paymentStatus;
  }
  if (search && search.trim()) {
    params.search = search.trim();
  }
  if (dateFrom) {
    params.dateFrom = dateFrom;
  }
  if (dateTo) {
    params.dateTo = dateTo;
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

export const getCustomers = async ({ search = '' } = {}) => {
  const params = {};
  if (search.trim()) params.search = search.trim();
  const response = await api.get('/admin/customers', { params });
  return response.data;
};

export const getCustomerDetails = async (customerId) => {
  const response = await api.get(`/admin/customers/${customerId}`);
  return response.data;
};

export const getPayments = async ({ status = 'All', search = '' } = {}) => {
  const params = {};
  if (status && status !== 'All') params.status = status;
  if (search.trim()) params.search = search.trim();
  const response = await api.get('/admin/payments', { params });
  return response.data;
};

export const getAdminProfile = async () => {
  const response = await api.get('/admin/profile');
  return response.data;
};

export const updateAdminProfile = async (payload) => {
  const response = await api.patch('/admin/profile', payload);
  return response.data;
};

export const changeAdminPassword = async (payload) => {
  const response = await api.patch('/admin/password', payload);
  return response.data;
};

export const getNotifications = async () => {
  const response = await api.get('/admin/notifications');
  return response.data;
};

export const markNotificationRead = async (notificationId, read = true) => {
  const response = await api.patch(`/admin/notifications/${encodeURIComponent(notificationId)}/read`, { read });
  return response.data;
};

export const markAllNotificationsRead = async (ids = []) => {
  const response = await api.patch('/admin/notifications/read-all', { ids });
  return response.data;
};

export const updateCustomerRestriction = async (customerId, payload) => {
  const response = await api.patch(`/admin/customers/${customerId}/restriction`, payload);
  return response.data;
};

export const revokeAdminSessions = async () => {
  const response = await api.post('/admin/revoke-sessions');
  return response.data;
};

export const unlinkAdminGoogle = async () => {
  const response = await api.delete('/admin/google-link');
  return response.data;
};
