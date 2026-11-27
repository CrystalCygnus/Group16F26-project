// Test-process-only guard; never load this into the running application.
const path = require('node:path');
const { createRequire } = require('node:module');
const backendRequire = createRequire(path.resolve(__dirname, '../../backend/package.json'));
// db.js normally loads .env on import. Disable that read for mock-only validation.
backendRequire('dotenv').config = () => ({ parsed: {} });
const blocked = () => { throw new Error('Real DB/SMTP access blocked in mock-only tests'); };
const mysql = backendRequire('mysql2/promise');
mysql.createPool = blocked;
mysql.createConnection = blocked;
backendRequire('nodemailer').createTransport = blocked;
