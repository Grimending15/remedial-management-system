import axios from 'axios';

let accessTokenMemory = typeof window !== 'undefined' ? localStorage.getItem('rm_access_token') : null;
let temporalHeadersMemory = {
  academicYearId: null,
  termId: null,
  sectionId: null,
};

export function setAccessToken(token) {
  accessTokenMemory = token;
  if (typeof window !== 'undefined') {
    if (token) {
      localStorage.setItem('rm_access_token', token);
    } else {
      localStorage.removeItem('rm_access_token');
    }
  }
}

export function getAccessToken() {
  if (accessTokenMemory) return accessTokenMemory;
  if (typeof window !== 'undefined') {
    accessTokenMemory = localStorage.getItem('rm_access_token');
    return accessTokenMemory;
  }
  return null;
}

export function setTemporalHeaders(headers) {
  temporalHeadersMemory = { ...temporalHeadersMemory, ...headers };
}

export function getTemporalHeaders() {
  return temporalHeadersMemory;
}

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (temporalHeadersMemory.academicYearId) {
    config.headers['x-academic-year-id'] = String(temporalHeadersMemory.academicYearId);
  }
  if (temporalHeadersMemory.termId) {
    config.headers['x-term-id'] = String(temporalHeadersMemory.termId);
  }
  if (temporalHeadersMemory.sectionId) {
    config.headers['x-section-id'] = String(temporalHeadersMemory.sectionId);
  }
  return config;
});

let refreshPromise = null;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const isAuthEndpoint =
      originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.includes('/auth/refresh');

    if (error.response?.status === 401 && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post('/api/auth/refresh', {}, { withCredentials: true })
            .then((res) => {
              const newToken = res.data?.data?.accessToken || null;
              setAccessToken(newToken);
              return newToken;
            })
            .catch(() => {
              setAccessToken(null);
              return null;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }

        const newToken = await refreshPromise;
        if (newToken) {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return api(originalRequest);
        }
      } catch {
        setAccessToken(null);
      }
    }

    const friendlyFallback = !error.response
      ? error.code === 'ECONNABORTED'
        ? 'The request took too long. Please try again.'
        : 'Could not connect to the server. Check your connection and try again.'
      : error.response.status === 404
        ? error.response.data?.message || 'The requested item could not be found.'
        : error.response.status === 429
          ? error.response.data?.message || 'Too many requests. Please wait a moment and try again.'
          : error.response.status >= 500
            ? error.response.data?.message || 'Something went wrong on the server. Please try again.'
            : error.response.data?.message || 'Could not complete your request. Please check your details and try again.';

    error.friendlyMessage = friendlyFallback;
    if (error.response && (!error.response.data || typeof error.response.data !== 'object')) {
      error.response.data = { success: false, message: friendlyFallback };
    } else if (error.response?.data && !error.response.data.message) {
      error.response.data.message = friendlyFallback;
    }

    return Promise.reject(error);
  }
);
