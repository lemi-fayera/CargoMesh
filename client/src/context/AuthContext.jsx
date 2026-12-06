import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  clearCsrfToken,
  fetchCurrentUser,
  loginAccount,
  logoutAccount,
  registerAccount,
} from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [authState, setAuthState] = useState({
    status: 'loading',
    user: null,
    organization: null,
    membership: null,
    error: null,
  });

  const refreshAuth = useCallback(async (signal) => {
    setAuthState((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      const data = await fetchCurrentUser({ signal });
      setAuthState({
        status: 'authenticated',
        user: data.user,
        organization: data.organization,
        membership: data.membership,
        error: null,
      });
      return data;
    } catch (error) {
      if (error?.name === 'AbortError') {
        return null;
      }

      if (error?.status === 401) {
        clearCsrfToken();
        setAuthState({
          status: 'unauthenticated',
          user: null,
          organization: null,
          membership: null,
          error: null,
        });
        return null;
      }

      setAuthState({
        status: 'unauthenticated',
        user: null,
        organization: null,
        membership: null,
        error: error?.message || 'Unable to verify current session.',
      });
      return null;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refreshAuth(controller.signal);
    return () => controller.abort();
  }, [refreshAuth]);

  const register = useCallback(async (payload) => {
    const data = await registerAccount(payload);
    setAuthState({
      status: 'authenticated',
      user: data.user,
      organization: data.organization,
      membership: data.membership,
      error: null,
    });
    return data;
  }, []);

  const login = useCallback(async (payload) => {
    const data = await loginAccount(payload);
    setAuthState({
      status: 'authenticated',
      user: data.user,
      organization: data.organization,
      membership: data.membership,
      error: null,
    });
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
    } catch (error) {
      // Clear local auth state if the server session has already expired.
      if (error?.status !== 401) {
        throw error;
      }
    }

    setAuthState({
      status: 'unauthenticated',
      user: null,
      organization: null,
      membership: null,
      error: null,
    });
  }, []);

  const updateOrganization = useCallback((nextOrganization) => {
    if (!nextOrganization) {
      return;
    }
    setAuthState((prev) => ({
      ...prev,
      organization: nextOrganization,
    }));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...authState,
        register,
        login,
        logout,
        refreshAuth,
        updateOrganization,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
