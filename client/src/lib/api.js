import axios from 'axios';
import { useAuth } from '../store/auth';

export const api = axios.create({ baseURL: '/api/v1', withCredentials: true });

api.interceptors.request.use((config) => {
  const token = useAuth.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// One refresh at a time, shared by every request that hits a 401 together.
let refreshing = null;
export function refreshSession() {
  refreshing ||= axios
    .post('/api/v1/auth/refresh', null, { withCredentials: true })
    .then((r) => {
      useAuth.getState().setAuth(r.data.user, r.data.accessToken);
      return r.data.accessToken;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const original = error.config;
    const skip = /\/auth\/(login|register|refresh)/.test(original?.url || '');
    if (error.response?.status === 401 && !original._retry && !skip) {
      original._retry = true;
      try {
        await refreshSession();
        return api(original);
      } catch {
        useAuth.getState().clear();
      }
    }
    return Promise.reject(error);
  }
);

export const errMsg = (e) => e?.response?.data?.message || e?.message || 'Something went wrong';
