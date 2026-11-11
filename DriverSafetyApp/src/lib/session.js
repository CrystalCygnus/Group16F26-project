// The signed-in session as kept on the device: the token from POST /api/login and the
// account it belongs to. Pure logic over an injected storage adapter, so it does not
// depend on React Native (the real adapter is lib/secureStorage.js).
const SESSION_KEY = 'driversafety.session.v1';

// Every key the app keeps on the device. clear() removes all of them, so anything new
// that is persisted must be listed here to be wiped when the person logs out.
const PERSISTED_KEYS = Object.freeze([SESSION_KEY]);

function isValidUser(user) {
  return Boolean(
    user && typeof user === 'object' &&
    Number.isSafeInteger(user.userId) &&
    typeof user.fullName === 'string' &&
    typeof user.email === 'string' &&
    typeof user.role === 'string' && user.role
  );
}

function isValidSession(session) {
  return Boolean(
    session && typeof session === 'object' &&
    typeof session.token === 'string' && session.token &&
    isValidUser(session.user)
  );
}

// Keeps only the fields the app uses, whatever else the server sends.
function normalizeSession(session) {
  if (!isValidSession(session)) throw new TypeError('Invalid session.');
  const { userId, fullName, email, role } = session.user;
  return { token: session.token, user: { userId, fullName, email, role } };
}

function createSessionStore({ storage }) {
  if (!storage) throw new TypeError('storage is required.');

  async function clear() {
    await Promise.all(PERSISTED_KEYS.map((key) => storage.removeItem(key)));
  }

  // Resolves to the stored session or null. Never throws: unreadable, corrupt or
  // incomplete data counts as "not signed in" (and is removed).
  async function load() {
    let raw;
    try {
      raw = await storage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
    if (!raw) return null;
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // fall through: treated as corrupt
    }
    if (!isValidSession(parsed)) {
      await clear().catch(() => {});
      return null;
    }
    return normalizeSession(parsed);
  }

  async function save(session) {
    await storage.setItem(SESSION_KEY, JSON.stringify(normalizeSession(session)));
  }

  return { load, save, clear };
}

module.exports = { SESSION_KEY, PERSISTED_KEYS, isValidUser, isValidSession, normalizeSession, createSessionStore };
