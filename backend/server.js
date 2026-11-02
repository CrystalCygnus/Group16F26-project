const express = require('express');
const { getPool } = require('./db');
const { createVehicleLink } = require('./vehicle-links');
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
