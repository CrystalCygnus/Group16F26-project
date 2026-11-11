const express = require('express');
const { getPool } = require('./db');
const { createVehicleLink, unlinkVehicle } = require('./vehicle-links');
const { createParentInvitationService, createParentInvitationWorkflow,
  createParentInvitationAcceptanceService } = require('./parent-invitations');
const { createParentInvitationRepository } = require('./parent-invitation-repository');
const { createInvitationEmailService } = require('./parent-invitation-email');
const { createSmtpTransport } = require('./smtp-transport');
const { safeDatabaseError, safeInvitationDiagnostic } = require('./db-diagnostics');
const { createRegistrationService } = require('./registration');
const { recordConsent, getLatestConsent } = require('./consent');

const PORT = process.env.PORT || 3000;

// Authentication/authorization is unfinished: driverId is still supplied by the caller.

function createApp({ parentInvitationWorkflow, registration,
  resolveAuthenticatedUser = async () => null, parentInvitationAcceptance } = {}) {
  const app = express();
  const registerUser = registration || createRegistrationService({ getPool });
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

  app.use(express.json());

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

  // UC-12: save the Driver's Allow / Decline decision (driverId supplied by the caller until auth exists).
  app.post('/api/consents', async (req, res) => {
    try {
      const consent = await recordConsent(getPool(), req.body);
      return res.status(201).json({ consent });
    } catch (error) {
      if ([400, 404, 422].includes(error.status)) return res.status(error.status).json({ error: error.message });
      console.error('Saving consent failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Saving consent is temporarily unavailable.' });
    }
  });

  // UC-12: checked before each trip. consent is null when the Driver has never answered.
  app.get('/api/consents/latest', async (req, res) => {
    const driverId = /^[1-9]\d{0,9}$/.test(String(req.query.driverId)) ? Number(req.query.driverId) : NaN;
    try {
      const consent = await getLatestConsent(getPool(), driverId, req.query.consentType);
      return res.json({ consent });
    } catch (error) {
      if (error.status === 400) return res.status(400).json({ error: error.message });
      console.error('Reading consent failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Reading consent is temporarily unavailable.' });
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
