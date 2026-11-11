// Read-only repository verification. No SQL execution, application import or .env read.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const clean = text => text.replace(/--[^\n]*/g, '');
const columns = new Map();
for (const name of ['init/001-core-tables.sql', 'init/002-parent-invitations.sql', 'migrations/001-phase2-erd.sql']) {
  const sql = clean(read('database/' + name));
  for (const [, table, body] of sql.matchAll(/CREATE TABLE `([^`]+)` \(([\s\S]*?)\) ENGINE=InnoDB;/g)) {
    assert.equal(table, table.toLowerCase());
    assert(!columns.has(table), 'duplicate table');
    for (const [, target] of body.matchAll(/REFERENCES `([^`]+)`/g)) assert(columns.has(target), 'FK dependency');
    columns.set(table, new Set([...body.matchAll(/^\s*`([^`]+)`\s+\w+/gm)].map(x => x[1])));
  }
  assert(!/(?:^|;)\s*(DROP|DELETE|TRUNCATE|ALTER|RENAME|REPLACE)\b/i.test(sql));
}
assert.equal(columns.size, 9);
const granted = new Set();
const sql = clean(read('database/permissions/002-current-features.sql'));
for (const [, specs, table] of sql.matchAll(/GRANT\s+([\s\S]*?)\s+ON\s+`driver_monitoring_dev`\.`(\w+)`\s+TO/g)) {
  assert(columns.has(table));
  for (const [, op, list] of specs.matchAll(/(SELECT|INSERT|UPDATE)\s*\(([^)]+)\)/g)) {
    for (const col of list.replace(/`/g, '').split(',').map(x => x.trim())) {
      assert(columns.get(table).has(col), 'grant column absent from DDL');
      granted.add(`${table}:${op}:${col}`);
    }
  }
}
let queries = 0;
const need = (table, op, col) => assert(granted.has(`${table}:${op}:${col}`), `missing ${table}:${op}:${col}`);
// Scoped parser for current simple single-table queries; reject unsupported forms.
for (const file of ['vehicle-links.js', 'parent-invitation-repository.js', 'registration.js', 'verify-vehicle-link.js', 'consent.js']) {
  const source = read('backend/' + file);
  for (const [, , raw] of source.matchAll(/(?:execute|query)\(\s*(['"`])([\s\S]*?)\1/g)) {
    queries++;
    const q = raw.replace(/'[^']*'/g, "''");
    const table = q.match(/(?:FROM|INTO|UPDATE)\s+(\w+)/i)?.[1];
    assert(columns.has(table), 'unrecognized query table');
    const known = text => [...new Set((text.match(/\b[a-z_]+\b/gi) || []).filter(x => columns.get(table).has(x)))];
    if (/^SELECT/i.test(q)) {
      assert(!/\bJOIN\b|SELECT\s+\*/i.test(q), 'review new SELECT form');
      for (const col of known(q)) need(table, 'SELECT', col);
      if (/FOR UPDATE/i.test(q)) assert([...granted].some(x => x.startsWith(table + ':UPDATE:')), 'locking grant');
    } else if (/^INSERT/i.test(q)) {
      for (const col of known(q.match(/\(([^)]+)\)/)[1])) need(table, 'INSERT', col);
    } else if (/^UPDATE/i.test(q)) {
      const set = q.match(/\bSET\s+([\s\S]*?)\s+WHERE/i)[1];
      for (const assignment of set.split(',')) {
        const [, lhs, rhs] = assignment.match(/^\s*(\w+)\s*=([\s\S]*)$/);
        need(table, 'UPDATE', lhs);
        for (const col of known(rhs)) need(table, 'SELECT', col);
      }
      for (const col of known(q.split(/\bWHERE\b/i)[1])) need(table, 'SELECT', col);
    } else throw new Error('review new query form');
  }
}
assert(queries > 10);
for (const name of ['002-current-features.sql', '003-future-auth.sql']) {
  const text = clean(read('database/permissions/' + name));
  assert(!/\b(ALL|DELETE|DROP|ALTER|CREATE|REVOKE|IDENTIFIED)\b|GRANT\s+OPTION/i.test(text));
  assert(!/\bon\s+[^;]*\*/i.test(text));
}
const seed = clean(read('database/seeds/001-local-demo.sql'));
assert.equal((seed.match(/INSERT INTO `users`/g) || []).length, 2);
assert.equal((seed.match(/INSERT INTO `vehicles`/g) || []).length, 1);
assert.equal((seed.match(/WHERE NOT EXISTS/g) || []).length, 3);
assert(!/INSERT INTO `(drivervehicles|parentdriverlinks|parentinvitations)`/.test(seed));
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
assert.equal(git(['ls-files', '--', 'backend/.env']).trim(), '', '.env must not be tracked');
assert.equal(git(['check-ignore', 'backend/.env']).trim(), 'backend/.env');
const tracked = git(['ls-files', '-z']).split('\0').filter(Boolean);
const candidates = [];
for (const name of tracked) {
  // Exclude private environment files by path BEFORE any read.
  if (/(^|\/)\.env(?:\.|$)/.test(name) && !name.endsWith('.example')) {
    candidates.push(name + ': tracked private environment path'); continue;
  }
  if (!/\.(?:js|cjs|json|md|sql|ya?ml|example|pem|key)$/i.test(name)) continue;
  const text = read(name);
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bAKIA[A-Z0-9]{16}\b|(?:mysql|smtps?):\/\/[^\s:/]+:[^\s@]+@/.test(text)) candidates.push(name);
  // Only dotenv-style exact assignment lines; no value is printed.
  if (/^[ \t]*(?:DB_PASSWORD|SMTP_PASSWORD|SMTP_USER)[ \t]*=[ \t]*[^\s#]+/m.test(text)) candidates.push(name);
}
assert.equal(candidates.length, 0, 'review possible secret paths only: ' + candidates.join(', '));
console.log(`PASS: 9 ordered lowercase tables; ${queries} API/helper SQL statements covered by column grants`);
console.log('PASS: limited grants, guarded seed, .env ignored/untracked; tracked checkout credential-pattern scan');
console.log('LIMIT: scoped static checks, not a SQL parser, live test, exhaustive secret scan or Git-history audit');
