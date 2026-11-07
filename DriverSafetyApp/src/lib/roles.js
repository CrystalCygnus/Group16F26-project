// Roles a person can choose when registering. `value` must match the backend's
// accepted role strings exactly (backend/registration.js).
const ROLES = Object.freeze([
  Object.freeze({
    value: 'Driver',
    label: 'Driver',
    description: 'Record trips and see your driving score.',
  }),
  Object.freeze({
    value: 'Parent',
    label: 'Parent',
    description: 'Follow the drivers who have invited you.',
  }),
]);

// Where each role lands after registering. Every entry in ROLES needs one.
const HOME_ROUTES = Object.freeze({
  Driver: '/driver',
  Parent: '/parent',
});

// Returns null for an unknown role so callers can fall back instead of navigating to a bad route.
function homeRouteForRole(role) {
  return typeof role === 'string' && Object.hasOwn(HOME_ROUTES, role) ? HOME_ROUTES[role] : null;
}

module.exports = { ROLES, homeRouteForRole };
