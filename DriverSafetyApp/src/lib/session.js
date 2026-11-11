// The signed-in user for this app session (kept in memory only).
// Registration sets it today; Log In (US-04) can set it the same way later.
let currentUser = null;

export function setCurrentUser(user) {
  currentUser = user ?? null;
}

export function getCurrentUser() {
  return currentUser;
}
