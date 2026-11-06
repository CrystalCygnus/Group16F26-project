const express = require('express');
const { getPool } = require('./db');
const { createVehicleLink, unlinkVehicle } = require('./vehicle-links');
const { safeDatabaseError } = require('./db-diagnostics');

const app = express();
const PORT = process.env.PORT || 3000;

// Authentication/authorization is unfinished: driverId is still supplied by the caller.

// Parse JSON request bodies for future API endpoints.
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

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Backend server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
