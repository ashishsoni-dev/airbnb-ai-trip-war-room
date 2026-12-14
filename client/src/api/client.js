const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';

export function getStoredTokens() {
  return {
    accessToken: localStorage.getItem('warroom_access_token'),
    refreshToken: localStorage.getItem('warroom_refresh_token')
  };
}

export function setStoredTokens({ accessToken, refreshToken }) {
  if (accessToken) localStorage.setItem('warroom_access_token', accessToken);
  if (refreshToken) localStorage.setItem('warroom_refresh_token', refreshToken);
}

export function clearStoredTokens() {
  localStorage.removeItem('warroom_access_token');
  localStorage.removeItem('warroom_refresh_token');
  localStorage.removeItem('warroom_user');
}

async function refreshAccessToken() {
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;

  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken })
  });
  if (!res.ok) {
    clearStoredTokens();
    return null;
  }
  const data = await res.json();
  setStoredTokens(data);
  if (data.user) {
    localStorage.setItem('warroom_user', JSON.stringify(data.user));
  }
  return data.accessToken;
}

export async function apiFetch(path, options = {}, retry = true) {
  const { accessToken } = getStoredTokens();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers
  });

  if (response.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiFetch(path, options, false);
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.details = data;
    throw error;
  }

  return data;
}

export async function apiRequest(path, options = {}) {
  const { token, body, headers = {}, ...rest } = options;
  const mergedHeaders = { ...headers };
  if (token) {
    mergedHeaders.Authorization = `Bearer ${token}`;
  }
  const normalizedBody =
    body !== undefined && typeof body !== 'string' ? JSON.stringify(body) : body;

  return apiFetch(path, {
    ...rest,
    headers: mergedHeaders,
    ...(normalizedBody !== undefined ? { body: normalizedBody } : {})
  });
}