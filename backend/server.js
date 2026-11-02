const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON request bodies for future API endpoints.
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`Backend server running at http://localhost:${PORT}`);
});
