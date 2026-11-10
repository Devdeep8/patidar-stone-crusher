"use client";

// src/store/auth.store.ts
// Framework-free auth store bound to React via useSyncExternalStore.
// The session itself lives in httpOnly cookies managed by the backend;
// this store only mirrors the profile in memory (nothing in localStorage).
import { useEffect, useSyncExternalStore } from "react";
import { authService, type UserProfile, type LoginPayload } from "@/services/auth.service";
import { setAuthToken, setSessionExpiredHandler, ApiError } from "@/services/api.service";

type AuthState = {
  user: UserProfile | null;
  authenticated: boolean;
  /** True once the auth status is known (after the /me check on mount). */
  hydrated: boolean;
};

const INITIAL_STATE: AuthState = {
  user: null,
  authenticated: false,
  hydrated: false,
};

let state: AuthState = INITIAL_STATE;
let hydrateStarted = false;
const listeners = new Set<() => void>();

// Heartbeat: while logged in, ping /auth/me every HEARTBEAT_MS. If the
// session was killed server-side (e.g. an admin changed the user's role —
// token_version bump invalidates access AND refresh tokens), the very next
// heartbeat 401s, the refresh fails, and the app drops to the login screen
// without the user touching anything.
const HEARTBEAT_MS = 10_000;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

const setState = (patch: Partial<AuthState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

const stopHeartbeat = () => {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
};

const startHeartbeat = () => {
  if (typeof window === "undefined" || heartbeatTimer) return;
  heartbeatTimer = setInterval(async () => {
    if (!state.authenticated) {
      stopHeartbeat();
      return;
    }
    try {
      // Also keeps the in-memory profile (incl. role) fresh
      const user = await authService.getProfile();
      setState({ user });
    } catch (error) {
      // Only an auth failure means the session is dead. Network errors
      // (offline, server restart) are transient — keep the session and try
      // again on the next tick.
      if (error instanceof ApiError && error.statusCode === 401) {
        stopHeartbeat();
        setAuthToken(null);
        setState({ user: null, authenticated: false });
      }
    }
  }, HEARTBEAT_MS);
};

// Wired from api.service: refresh-cookie rejected → session is dead
setSessionExpiredHandler(() => {
  stopHeartbeat();
  setAuthToken(null);
  setState({ user: null, authenticated: false });
});

export const authStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getSnapshot: () => state,

  /**
   * Resolve the auth status once on mount by calling /me with the cookie —
   * no refresh needed here. (If the access token happens to be expired,
   * apiRequest's 401 retry silently refreshes it.)
   * Until this settles, `hydrated` stays false so route guards don't
   * redirect prematurely.
   */
  hydrate() {
    if (hydrateStarted || typeof window === "undefined") return;
    hydrateStarted = true;

    authService
      .getProfile()
      .then((user) => {
        setState({ user, authenticated: true, hydrated: true });
        startHeartbeat();
      })
      .catch(() => setState({ user: null, authenticated: false, hydrated: true }));
  },

  async login(payload: LoginPayload) {
    const { user, accessToken } = await authService.login(payload);
    setAuthToken(accessToken);
    setState({ user, authenticated: true });
    startHeartbeat();
    return user;
  },

  async logout() {
    stopHeartbeat();
    try {
      await authService.logout(); // clears the cookies server-side
    } catch {
      // Cookie already invalid/expired — reset the local state regardless.
    }
    setAuthToken(null);
    setState({ user: null, authenticated: false });
  },
};

/** React binding for the auth store. Re-renders on every session change. */
export function useAuthStore(): AuthState {
  const snapshot = useSyncExternalStore(authStore.subscribe, authStore.getSnapshot, authStore.getSnapshot);

  useEffect(() => {
    authStore.hydrate();
  }, []);

  return snapshot;
}
