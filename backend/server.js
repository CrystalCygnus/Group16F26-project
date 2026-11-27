const express = require('express');
const { getPool } = require('./db');
const { createVehicleLink, unlinkVehicle, listVehiclesForDriver } = require('./vehicle-links');
const { createParentInvitationService, createParentInvitationWorkflow,
  createParentInvitationAcceptanceService } = require('./parent-invitations');
const { createParentInvitationRepository } = require('./parent-invitation-repository');
const { createInvitationEmailService } = require('./parent-invitation-email');
const { createSmtpTransport } = require('./smtp-transport');
const { safeDatabaseError, safeInvitationDiagnostic } = require('./db-diagnostics');
const { createRegistrationService } = require('./registration');
const { createLoginService } = require('./login');
const { createAuthMiddleware, requireRole } = require('./auth');
const { createLogoutService } = require('./logout');
const { createProfileService } = require('./profile');
const { recordConsent, getLatestConsent } = require('./consent');
const { startTrip, endTrip, listCompletedTrips, getTripDetails } = require('./trips');
const { listLinkedDriversTrips, getLinkedDriverTripDetails } = require('./parent-trips');

const PORT = process.env.PORT || 3000;

// Log in issues session tokens and createAuthMiddleware verifies them (see /api/me), but the vehicle-link
// and parent-invitation routes below are not behind it yet: driverId is still supplied by the caller.

function createApp({ parentInvitationWorkflow, registration, login, logout, authenticate,
  resolveAuthenticatedUser = async () => null, parentInvitationAcceptance, profile } = {}) {
  const app = express();
  const registerUser = registration || createRegistrationService({ getPool });
  const loginUser = login || createLoginService({ getPool });
  const requireLogin = authenticate || createAuthMiddleware({ getPool });
  const revokeSession = logout || createLogoutService({ getPool });
  const updateProfile = profile || createProfileService({ getPool });
  const repository = createParentInvitationRepository(getPool);
  const acceptInvitation = parentInvitationAcceptance ||
    createParentInvitationAcceptanceService({ repository });
  const invitationWorkflow = parentInvitationWorkflow || createParentInvitationWorkflow({
    repository,
    invitationService: createParentInvitationService({ repository }),
    emailService: createInvitationEmailService({
      transportFactory: () => createSmtpTransport(),
    }),
  });

  // 5 MB so End Trip can send a long trip's samples (about 100 bytes per second of driving).
  app.use(express.json({ limit: '5mb' }));

  app.post('/api/parent-invitations/accept', async (req, res) => {
    try {
      // Integration boundary for future verified sessions; default is fail-closed.
      const principal = await resolveAuthenticatedUser(req);
      const result = await acceptInvitation(req.body || {}, principal);
      return res.status(200).json(result);
    } catch (error) {
      if ([400, 401, 403, 409, 410, 422].includes(error.status)) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Invitation acceptance failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Invitation acceptance is temporarily unavailable.' });
    }
  });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/register', async (req, res) => {
    try {
      const result = await registerUser(req.body);
      return res.status(201).json(result);
    } catch (error) {
      if (error.status === 400) {
        return res.status(400).json({ error: error.message, fields: error.fields || {} });
      }
      if (error.status === 409) return res.status(409).json({ error: error.message });
      // Never log the request body, SQL text or hashes: only validated error metadata.
      console.error('Registration failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Registration is temporarily unavailable.' });
    }
  });

  app.post('/api/login', async (req, res) => {
    try {
      const result = await loginUser(req.body);
      // The response carries a session token: browsers and proxies must not keep a copy.
      res.set('Cache-Control', 'no-store');
      return res.json(result);
    } catch (error) {
      if (error.status === 400) {
        return res.status(400).json({ error: error.message, fields: error.fields || {} });
      }
      if (error.status === 401) return res.status(401).json({ error: error.message });
      // Never log the request body, SQL text, password hashes or tokens.
      console.error('Login failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Log in is temporarily unavailable.' });
    }
  });

  // First route behind the auth middleware: who is this token for? The app calls it on
  // start-up to learn the current role and to find out whether a stored token still works.
  app.get('/api/me', requireLogin, (req, res) => {
    res.json({ user: req.auth.user });
  });

  // Edit profile: change the signed-in account's name, email and/or password. Which account is decided
  // by the token, never by the body.
  app.patch('/api/me', requireLogin, async (req, res) => {
    try {
      return res.json(await updateProfile(req.auth.user, req.body));
    } catch (error) {
      if (error.status === 400) {
        return res.status(400).json({ error: error.message, fields: error.fields || {} });
      }
      if (error.status === 409) return res.status(409).json({ error: error.message });
      // Never log the request body, SQL text or hashes: only validated error metadata.
      console.error('Profile update failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Saving your profile is temporarily unavailable.' });
    }
  });

  // UC-12: save the signed-in Driver's Allow / Decline decision.
  app.post('/api/consents', requireLogin, requireRole('Driver'), async (req, res) => {
    try {
      const consent = await recordConsent(getPool(), { ...req.body, driverId: req.auth.user.userId });
      return res.status(201).json({ consent });
    } catch (error) {
      if ([400, 404, 422].includes(error.status)) return res.status(error.status).json({ error: error.message });
      console.error('Saving consent failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Saving consent is temporarily unavailable.' });
    }
  });

  // UC-12: checked before each trip. consent is null when the Driver has never answered.
  app.get('/api/consents/latest', requireLogin, requireRole('Driver'), async (req, res) => {
    try {
      const consent = await getLatestConsent(getPool(), req.auth.user.userId, req.query.consentType);
      return res.json({ consent });
    } catch (error) {
      if (error.status === 400) return res.status(400).json({ error: error.message });
      console.error('Reading consent failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Reading consent is temporarily unavailable.' });
    }
  });

  // UC-2 Start Trip (AB#85): create the trip with status InProgress and the start time,
  // and return its ID. The Driver comes from the token, never from the request body.
  app.post('/api/trips', requireLogin, requireRole('Driver'), async (req, res) => {
    try {
      const trip = await startTrip(getPool(), req.auth.user.userId);
      return res.status(201).json({ trip });
    } catch (error) {
      if ([400, 404, 409, 422].includes(error.status)) return res.status(error.status).json({ error: error.message });
      console.error('Starting a trip failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Starting a trip is temporarily unavailable.' });
    }
  });

  // UC-11 View Trip History (AB#52): the signed-in Driver's completed trips, newest first.
  // A Parent gets the same list for the Drivers linked to them (read only, parent-trips.js).
  app.get('/api/trips', requireLogin, requireRole('Driver', 'Parent'), async (req, res) => {
    try {
      const { userId, role } = req.auth.user;
      const trips = role === 'Parent'
        ? await listLinkedDriversTrips(getPool(), userId)
        : await listCompletedTrips(getPool(), userId);
      return res.json({ trips });
    } catch (error) {
      if (error.status === 400) return res.status(400).json({ error: error.message });
      console.error('Reading trip history failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Trip history is temporarily unavailable.' });
    }
  });

  // UC-11 Trip Details: one of the signed-in Driver's completed trips, or for a Parent one of the
  // completed trips of a linked Driver.
  app.get('/api/trips/:tripId', requireLogin, requireRole('Driver', 'Parent'), async (req, res) => {
    try {
      const { userId, role } = req.auth.user;
      const tripId = Number(req.params.tripId);
      const trip = role === 'Parent'
        ? await getLinkedDriverTripDetails(getPool(), userId, tripId)
        : await getTripDetails(getPool(), userId, tripId);
      return res.json({ trip });
    } catch (error) {
      if ([400, 404].includes(error.status)) return res.status(error.status).json({ error: error.message });
      console.error('Reading trip details failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Trip details are temporarily unavailable.' });
    }
  });

  // UC-3 End Trip (US-11): save the trip's samples, then mark it Completed (NFR-4).
  app.post('/api/trips/:tripId/end', requireLogin, requireRole('Driver'), async (req, res) => {
    try {
      const trip = await endTrip(getPool(), req.auth.user.userId, Number(req.params.tripId), req.body?.samples);
      return res.json({ trip });
    } catch (error) {
      if ([400, 404, 413].includes(error.status)) return res.status(error.status).json({ error: error.message });
      console.error('Ending a trip failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'The trip could not be saved. Please try again.' });
    }
  });

  app.get('/api/me/vehicles', requireLogin, requireRole('Driver'), async (req, res) => {
    try {
      const vehicles = await listVehiclesForDriver(getPool(), req.auth.user.userId);
      return res.json({ vehicles });
    } catch (error) {
      console.error('Reading vehicles failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Vehicles are temporarily unavailable.' });
    }
  });

  app.post('/api/me/vehicle-links', requireLogin, requireRole('Driver'), async (req, res) => {
    const { vehicleId } = req.body || {};
    if (!Number.isInteger(vehicleId) || vehicleId <= 0 || vehicleId > 4294967295) {
      return res.status(400).json({ error: 'Choose a valid vehicle.' });
    }
    try {
      const link = await createVehicleLink(getPool(), req.auth.user.userId, vehicleId);
      return res.status(201).json({ link });
    } catch (error) {
      if ([404, 409, 422].includes(error.status)) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Vehicle linking failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Vehicle linking is temporarily unavailable.' });
    }
  });

  app.post('/api/vehicle-links', async (req, res) => {
    const { driverId, vehicleId } = req.body || {};

    if (
      !Number.isSafeInteger(driverId) || driverId <= 0 ||
      !Number.isSafeInteger(vehicleId) || vehicleId <= 0
    ) {
      return res.status(400).json({
        error: 'driverId and vehicleId must both be positive integers.',
      });
    }

    try {
      const link = await createVehicleLink(getPool(), driverId, vehicleId);
      return res.status(201).json({ link });
    } catch (error) {
      if ([404, 409, 422].includes(error.status)) {
        return res.status(error.status).json({ error: error.message });
      }
      // Do not expose SQL, connection settings or credentials in responses/logs.
      console.error('Vehicle linking failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Vehicle linking is temporarily unavailable.' });
    }
  });

  app.post('/api/parent-invitations', async (req, res) => {
    try {
      const result = await invitationWorkflow(req.body || {});
      return res.status(201).json(result);
    } catch (error) {
      if (error.status === 502 || error.status === 503 || !error.status) {
        console.error('Parent invitation operation failed:', safeInvitationDiagnostic(error));
      }
      if ([400, 404, 409, 422, 502, 503].includes(error.status)) {
        return res.status(error.status).json({ error: error.message });
      }
      return res.status(503).json({ error: 'Parent invitations are temporarily unavailable.' });
    }
  });

  app.delete('/api/vehicle-links/:linkId', async (req, res) => {
    const rawLinkId = req.params.linkId;
    const linkId = Number(rawLinkId);
    const { driverId } = req.body || {};
    // IDs in the existing schema are INT UNSIGNED (1..4294967295).
    // Reject decimals, whitespace, exponents and partially numeric URL values.
    if (!/^[1-9]\d{0,9}$/.test(rawLinkId) || linkId > 4294967295 ||
        !Number.isInteger(driverId) || driverId <= 0 || driverId > 4294967295) {
      return res.status(400).json({
        error: 'linkId and driverId must be positive integers up to 4294967295.',
      });
    }

    try {
      // DEVELOPMENT ONLY: matches ownership to a supplied ID, not a verified identity.
      const link = await unlinkVehicle(getPool(), driverId, linkId);
      return res.json({ message: 'Vehicle unlinked successfully.', link });
    } catch (error) {
      if ([404, 409, 422].includes(error.status)) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Vehicle unlinking failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Vehicle unlinking is temporarily unavailable.' });
    }
  });

  // Keep JSON parsing errors consistent with the API's other JSON responses.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body must be a valid JSON object.' });
    }
    next(err);
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Backend server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
module.exports.createApp = createApp;
