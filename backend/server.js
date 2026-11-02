const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

// Prototype only: no authentication or persistent storage.
// All links are lost when this server process restarts.
const vehicleLinks = [];

// Parse JSON request bodies for future API endpoints.
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/api/vehicle-links', (req, res) => {
  const { driverId, vehicleId } = req.body || {};

  if (
    !Number.isSafeInteger(driverId) || driverId <= 0 ||
    !Number.isSafeInteger(vehicleId) || vehicleId <= 0
  ) {
    return res.status(400).json({
      error: 'driverId and vehicleId must both be positive integers.',
    });
  }

  const existingLink = vehicleLinks.find((link) =>
    link.driverId === driverId &&
    link.vehicleId === vehicleId &&
    link.active
  );

  if (existingLink) {
    return res.status(409).json({
      error: 'This driver and vehicle are already actively linked.',
    });
  }

  const link = { driverId, vehicleId, active: true };
  vehicleLinks.push(link);

  return res.status(201).json({ link });
});

// Keep JSON parsing errors consistent with the API's other JSON responses.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be a valid JSON object.' });
  }
  next(err);
});

app.listen(PORT, () => {
  console.log(`Backend server running at http://localhost:${PORT}`);
});
