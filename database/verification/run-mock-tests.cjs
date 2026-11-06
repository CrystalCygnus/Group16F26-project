// Run the exact package.json test suite without reading .env or using DB/SMTP.
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const backend = path.resolve(__dirname, '../../backend');
const command = JSON.parse(fs.readFileSync(path.join(backend, 'package.json'), 'utf8')).scripts.test;
const args = command.split(/\s+/);
if (args.shift() !== 'node' || args.shift() !== '--test' ||
    !args.every(arg => /^[a-z0-9-]+\.test\.js$/i.test(arg))) {
  throw new Error('Review changed test command before running safely');
}
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(DB_|SMTP_|INVITATION_)/.test(key) || key === 'NODE_OPTIONS') delete env[key];
}
const result = spawnSync(process.execPath, ['--require', path.join(__dirname, 'mock-only-preload.cjs'),
  '--test', ...args], { cwd: backend, env, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
