/**
 * @file authStore.js
 * @description Global state management for authentication and session lifecycle.
 * Utilizes Zustand for state persistence and handles JWT token storage, 
 * session timeout logic, and user profile synchronization with localStorage.
 * 
 * Flow:
 * 1. State Initialization: On load, it checks localStorage for existing tokens 
 *    and validates their freshness based on the SESSION_TIMEOUT_MS.
 * 2. Auth Actions: setAuth and updateTokens manage the acquisition and refresh 
 *    of access/refresh tokens.
 * 3. Session Security: markSessionActivity and validateSession track user activity 
 *    to prevent unauthorized access after prolonged inactivity.
 * 4. Termination: logout clears all sensitive data from memory and persistent storage.
 */

import { create } from 'zustand';

export const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

export const AUTH_STORAGE_KEYS = {
  token: 'qreek_token',
  refreshToken: 'qreek_refresh_token',
  user: 'qreek_user',
  lastActivity: 'qreek_session_last_activity',
};

/**
 * Clears all authentication-related items from local storage.
 */
export function clearStoredSession() {
  localStorage.removeItem(AUTH_STORAGE_KEYS.token);
  localStorage.removeItem(AUTH_STORAGE_KEYS.refreshToken);
  localStorage.removeItem(AUTH_STORAGE_KEYS.user);
  localStorage.removeItem(AUTH_STORAGE_KEYS.lastActivity);
}

/**
 * Checks if the session has expired based on the last activity timestamp.
 * @param {number|string} lastActivity - The timestamp of the last activity.
 * @param {number} [now=Date.now()] - The current timestamp.
 * @returns {boolean} True if the session has expired.
 */
export function isSessionExpired(lastActivity, now = Date.now()) {
  const lastActiveAt = Number(lastActivity);
  return !lastActiveAt || now - lastActiveAt > SESSION_TIMEOUT_MS;
}

/**
 * Updates the last activity timestamp in local storage.
 * @param {number} [now=Date.now()] - The timestamp to set.
 */
export function markSessionActivity(now = Date.now()) {
  localStorage.setItem(AUTH_STORAGE_KEYS.lastActivity, String(now));
}

/**
 * Checks if there is a valid, non-expired session stored in local storage.
 * @returns {boolean} True if a valid session exists.
 */
export function hasStoredActiveSession() {
  const token = localStorage.getItem(AUTH_STORAGE_KEYS.token);
  const refreshToken = localStorage.getItem(AUTH_STORAGE_KEYS.refreshToken);
  const lastActivity = localStorage.getItem(AUTH_STORAGE_KEYS.lastActivity);
  return !!token && !!refreshToken && !isSessionExpired(lastActivity);
}

const stored = (() => {
  try {
    const token = localStorage.getItem(AUTH_STORAGE_KEYS.token);
    const refreshToken = localStorage.getItem(AUTH_STORAGE_KEYS.refreshToken);
    const user  = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEYS.user) || 'null');
    const lastActivity = localStorage.getItem(AUTH_STORAGE_KEYS.lastActivity);

    if (!token || !refreshToken || isSessionExpired(lastActivity)) {
      clearStoredSession();
      return { token: null, refreshToken: null, user: null };
    }

    return { token, refreshToken, user };
  } catch {
    clearStoredSession();
    return { token: null, refreshToken: null, user: null };
  }
})();

/**
 * Zustand store for managing authentication state.
 * Handles token storage, session validation, and user profile management.
 */
const useAuthStore = create(set => ({
  token:           stored.token,
  refreshToken:    stored.refreshToken,
  user:            stored.user,
  isAuthenticated: !!stored.token && !!stored.refreshToken,

  setAuth: ({ token, refresh_token: refreshToken, refreshToken: camelRefreshToken, user }) => {
    const nextRefreshToken = refreshToken || camelRefreshToken;
    localStorage.setItem(AUTH_STORAGE_KEYS.token, token);
    if (nextRefreshToken) localStorage.setItem(AUTH_STORAGE_KEYS.refreshToken, nextRefreshToken);
    localStorage.setItem(AUTH_STORAGE_KEYS.user, JSON.stringify(user));
    markSessionActivity();
    set({ token, refreshToken: nextRefreshToken, user, isAuthenticated: true });
  },

  updateTokens: ({ token, refresh_token: refreshToken, refreshToken: camelRefreshToken }) => {
    const nextRefreshToken = refreshToken || camelRefreshToken;
    localStorage.setItem(AUTH_STORAGE_KEYS.token, token);
    if (nextRefreshToken) localStorage.setItem(AUTH_STORAGE_KEYS.refreshToken, nextRefreshToken);
    markSessionActivity();
    set({ token, refreshToken: nextRefreshToken, isAuthenticated: true });
  },

  updateUser: (user) => {
    localStorage.setItem(AUTH_STORAGE_KEYS.user, JSON.stringify(user));
    set({ user });
  },

  touchSession: () => {
    const token = localStorage.getItem(AUTH_STORAGE_KEYS.token);
    if (token) markSessionActivity();
  },

  validateSession: () => {
    const token = localStorage.getItem(AUTH_STORAGE_KEYS.token);
    const refreshToken = localStorage.getItem(AUTH_STORAGE_KEYS.refreshToken);
    const lastActivity = localStorage.getItem(AUTH_STORAGE_KEYS.lastActivity);

    if (!token || !refreshToken || isSessionExpired(lastActivity)) {
      clearStoredSession();
      set({ token: null, refreshToken: null, user: null, isAuthenticated: false });
      return false;
    }

    return true;
  },

  /**
   * @param {{ forgetDevice?: boolean }} [options] forgetDevice: true when the user
   * taps "Log out" themselves, so this phone stops getting their notifications.
   * Automatic logouts (expired session) keep notifications on.
   */
  logout: (options = {}) => {
    if (options.forgetDevice) {
      const token = localStorage.getItem(AUTH_STORAGE_KEYS.token);
      import('../lib/push.js').then((m) => m.forgetDeviceOnLogout(token)).catch(() => {});
    }
    clearStoredSession();
    set({ token: null, refreshToken: null, user: null, isAuthenticated: false });
  },
}));

export default useAuthStore;
