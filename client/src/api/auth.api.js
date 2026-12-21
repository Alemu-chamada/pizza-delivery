import api from './axios';

export const getMe = async () => {
  const response = await api.get('/auth/me');
  return response.data;
};

export const register = async ({ name, email, password }) => {
  const response = await api.post('/auth/register', { name, email, password });
  return response.data;
};

export const login = async ({ email, password, rememberMe = false }) => {
  const response = await api.post('/auth/login', { email, password, rememberMe });
  return response.data;
};

export const logout = async () => {
  const response = await api.post('/auth/logout');
  return response.data;
};

export const updateProfile = async ({ name }) => {
  const response = await api.patch('/auth/profile', { name });
  return response.data;
};

export const changePassword = async ({ currentPassword, newPassword }) => {
  const response = await api.patch('/auth/password', { currentPassword, newPassword });
  return response.data;
};

export const verifyEmail = async (token) => {
  const response = await api.get(`/auth/verify-email?token=${encodeURIComponent(token)}`);
  return response.data;
};

export const verifyCode = async ({ email, code }) => {
  const response = await api.post('/auth/verify-code', { email, code });
  return response.data;
};

export const resendCode = async (email) => {
  const response = await api.post('/auth/resend-code', { email });
  return response.data;
};

export const forgotPassword = async (email) => {
  const response = await api.post('/auth/forgot-password', { email });
  return response.data;
};

export const resetPassword = async ({ email, code, password }) => {
  const response = await api.post('/auth/reset-password', { email, code, password });
  return response.data;
};

export const getGoogleAuthUrl = (returnTo = '', from = '') => {
  const baseURL = import.meta.env.VITE_API_BASE_URL || '/api';
  const params = new URLSearchParams();
  if (returnTo) params.set('returnTo', returnTo);
  if (from) params.set('from', from);
  const qs = params.toString();
  return qs ? `${baseURL}/auth/google?${qs}` : `${baseURL}/auth/google`;
};

export const googleAuth = async ({ idToken, credential, code }) => {
  const response = await api.post('/auth/google', { idToken, credential, code });
  return response.data;
};
