import axios from 'axios';

// The one Axios instance for the whole app. Every request goes through here so the
// auth header and session-expiry handling stay in one place.
const api = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '/api' });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (!window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/reset-password')) {
        window.location.assign('/login');
      }
    }
    return Promise.reject(error);
  }
);

// Readable message for a failed request: the backend's message, or the fallback.
export function getErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.response) return fallback; // the server replied without a message
  if (err?.request || err?.isAxiosError) return 'Could not reach the server. Check your connection and try again.';
  return err?.message || fallback; // an error thrown by our own code
}

export default api;
