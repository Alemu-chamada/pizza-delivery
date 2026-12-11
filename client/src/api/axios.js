import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const requestUrl = error?.config?.url || '';
    const isAuthProbe = requestUrl.includes('/auth/me')
      || requestUrl.includes('/auth/login')
      || requestUrl.includes('/auth/admin-login')
      || requestUrl.includes('/auth/register');

    if (status === 401 && !isAuthProbe && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:session-expired'));
    }

    return Promise.reject(error);
  },
);

export default api;
