import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE_URL } from '../config';
import { fetchCurrentUser, revokeSession } from './authApi';
import { createSessionStore, normalizeSession } from './session';
import { secureStorage } from './secureStorage';

const defaultStore = createSessionStore({ storage: secureStorage });
const AuthContext = createContext(null);

const SIGNED_OUT = Object.freeze({ status: 'signedOut', session: null });

function sameUser(a, b) {
  return a.userId === b.userId && a.fullName === b.fullName && a.email === b.email && a.role === b.role;
}

// status: 'loading'   the stored session has not been read yet (the splash screen stays up)
//         'signedOut' no session
//         'signedIn'  session = { token, user: { userId, fullName, email, role } }
export function AuthProvider({ children, store = defaultStore }) {
  const [state, setState] = useState({ status: 'loading', session: null });
  // The latest state, readable from async code that started before the person logged out.
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await store.load();
      if (cancelled) return;
      if (!stored) {
        setState(SIGNED_OUT);
        return;
      }
      // Show the app at once from what is on the device (so it also opens offline) ...
      setState({ status: 'signedIn', session: stored });

      // ... then ask the server whether the token still works and what the role is now.
      const check = await fetchCurrentUser(stored.token, { baseUrl: API_BASE_URL });
      if (cancelled) return;
      if (check.status === 'invalid') {
        await store.clear().catch(() => {});
        // Only if this is still the session we checked (the person may have logged in again meanwhile).
        setState((current) => (current.session?.token === stored.token ? SIGNED_OUT : current));
      } else if (check.status === 'ok' && !sameUser(check.user, stored.user)) {
        // Do not write a session back to the device if the person logged out while we were asking.
        if (stateRef.current.session?.token !== stored.token) return;
        const refreshed = normalizeSession({ token: stored.token, user: check.user });
        await store.save(refreshed).catch(() => {});
        setState((current) => (current.session?.token === stored.token
          ? { status: 'signedIn', session: refreshed }
          : current));
      }
    })();
    return () => { cancelled = true; };
  }, [store]);

  // Called by the login screen with the response of POST /api/login. Once the state flips,
  // the route guards in app/_layout.js move the person to their home screen.
  const signIn = useCallback(async (session) => {
    const clean = normalizeSession(session); // throws on an unusable response
    try {
      await store.save(clean);
    } catch {
      // Storage failed: the person is still signed in for this run, they will just have
      // to log in again after restarting the app.
    }
    setState({ status: 'signedIn', session: clean });
  }, [store]);

  // Logs out: removes the token and the other saved data from the device, signs the app out
  // (the route guards in app/_layout.js then move the person to the login screen), and only then
  // tells the server to revoke the session. The server call is best effort and is not awaited:
  // logging out has to work offline too, and the token is already gone from the device.
  const signOut = useCallback(async () => {
    const token = stateRef.current.session?.token;
    if (!token) return;
    try {
      await store.clear();
    } catch {
      // Storage failed: still sign out of this run; the person can retry from the login screen.
    }
    setState(SIGNED_OUT);
    revokeSession(token, { baseUrl: API_BASE_URL });
  }, [store]);

  const value = useMemo(() => ({
    status: state.status,
    session: state.session,
    user: state.session?.user ?? null,
    role: state.session?.user?.role ?? null,
    signIn,
    signOut,
  }), [state, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.');
  return value;
}
