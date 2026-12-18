import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  TOKEN_STORAGE_KEY,
  fetchCurrentUser,
  loginDemo,
  loginUser,
  logoutUser,
  registerUser,
  setUnauthorizedHandler,
} from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  const clearToken = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }, []);

  const storeToken = useCallback((token, remember = true) => {
    clearToken();
    if (remember) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
  }, [clearToken]);

  const logout = useCallback(() => {
    // Best effort: tokens are stateless, the server only records the logout.
    logoutUser().catch(() => {});
    clearToken();
    setUser(null);
  }, [clearToken]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearToken();
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, [clearToken]);

  useEffect(() => {
    const token =
      sessionStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) {
      setInitializing(false);
      return;
    }

    let active = true;
    fetchCurrentUser()
      .then((me) => {
        if (active) setUser(me);
      })
      .catch(() => {
        clearToken();
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setInitializing(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email, password, remember = true) => {
    const data = await loginUser({ email, password });
    storeToken(data.access_token, remember);
    setUser(data.user);
    return data.user;
  }, [storeToken]);

  const register = useCallback(async (email, password, fullName, remember = true) => {
    const data = await registerUser({
      email,
      password,
      full_name: fullName || undefined,
    });
    storeToken(data.access_token, remember);
    setUser(data.user);
    return data.user;
  }, [storeToken]);

  const enterDemo = useCallback(async () => {
    const data = await loginDemo();
    // The demo lasts for this browser tab only.
    storeToken(data.access_token, false);
    setUser(data.user);
    return data.user;
  }, [storeToken]);

  return (
    <AuthContext.Provider value={{ user, setUser, initializing, login, register, enterDemo, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
