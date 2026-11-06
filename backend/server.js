const express = require('express');
const { getPool } = require('./db');
const { createVehicleLink } = require('./vehicle-links');
const { createParentInvitationService, createParentInvitationWorkflow } = require('./parent-invitations');
const { createParentInvitationRepository } = require('./parent-invitation-repository');
const { createInvitationEmailService } = require('./parent-invitation-email');
const { createSmtpTransport } = require('./smtp-transport');
const { safeDatabaseError, safeInvitationDiagnostic } = require('./db-diagnostics');

const PORT = process.env.PORT || 3000;

// Authentication/authorization is unfinished: driverId is still supplied by the caller.

function createApp({ parentInvitationWorkflow } = {}) {
  const app = express();
  const repository = createParentInvitationRepository(getPool);
  const invitationWorkflow = parentInvitationWorkflow || createParentInvitationWorkflow({
    repository,
    invitationService: createParentInvitationService({ repository }),
    emailService: createInvitationEmailService({
      transportFactory: () => createSmtpTransport(),
    }),
  });

  app.use(express.json());

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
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
