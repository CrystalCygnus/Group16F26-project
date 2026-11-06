const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { withUtcSessions } = require('./utc-pool');

function fixture(failSetup = false, failBusiness = false) {
  const calls = [];
  const connection = {
    async query(sql) { calls.push(sql); if (failSetup) throw new Error('setup failed'); return [[{ ok: true }], []]; },
    async execute(...args) { calls.push(['execute', ...args]); if (failBusiness) throw new Error('business failed'); return [[{ ok: true }], []]; },
    release() { calls.push('release'); },
    destroy() { calls.push('destroy'); },
  };
  const pool = withUtcSessions({ async getConnection() { calls.push('acquire'); return connection; } });
  return { pool, calls };
}

test('UTC session is awaited on every checkout and before pooled execute/query', async () => {
  const { pool, calls } = fixture();
  await pool.execute('SELECT ?', [1]);
  assert.deepEqual(calls, ['acquire', "SET SESSION time_zone = '+00:00'", ['execute', 'SELECT ?', [1]], 'release']);
  calls.length = 0;
  await pool.query('SELECT 2');
  assert.deepEqual(calls, ['acquire', "SET SESSION time_zone = '+00:00'", 'SELECT 2', 'release']);
  calls.length = 0;
  const c = await pool.getConnection();
  assert.deepEqual(calls, ['acquire', "SET SESSION time_zone = '+00:00'"]);
  c.release();
});

test('failed UTC session setup destroys connection and prevents business SQL', async () => {
  const { pool, calls } = fixture(true);
  await assert.rejects(pool.execute('INSERT must_not_run'), /setup failed/);
  assert.deepEqual(calls, ['acquire', "SET SESSION time_zone = '+00:00'", 'destroy']);
});

test('business query failure still releases the UTC connection', async () => {
  const { pool, calls } = fixture(false, true);
  await assert.rejects(pool.execute('bad query'), /business failed/);
  assert.equal(calls.at(-1), 'release');
});

for (const zone of ['UTC', 'America/Toronto']) {
  test(`invitation elapsed lifetime and mysql2 UTC encoding under ${zone}, including DST`, () => {
    const script = `
      const assert = require('node:assert/strict');
      const mysql = require('mysql2/promise');
      const { createParentInvitationService } = require('./parent-invitations');
      (async () => {
        for (const instant of ['2026-01-15T12:34:56.000Z', '2026-07-15T12:34:56.000Z',
          '2026-03-08T06:30:00.000Z', '2026-11-01T05:30:00.000Z']) {
          let saved;
          const start = new Date(instant);
          const service = createParentInvitationService({
            repository: { async createPendingInvitation(value) { saved=value; return {invitationId:1}; } },
            tokenFactory: () => 'x'.repeat(43), now: () => start
          });
          const result = await service({driverId:1,parentEmail:'utc.parent@example.test',consentGiven:true});
          assert.equal(saved.expiresAt - saved.consentGivenAt, 86400000);
          assert.equal(Date.parse(result.invitation.expiresAt)-Date.parse(result.invitation.createdAt),86400000);
          for (const date of [saved.consentGivenAt,saved.expiresAt]) {
            assert.equal(mysql.format('?', [date], false, 'Z'), "'"+date.toISOString().slice(0,23).replace('T',' ')+"'");
          }
        }
      })().catch(e => {console.error(e);process.exitCode=1;});
    `;
    execFileSync(process.execPath, ['-e', script], {
      cwd: __dirname, env: { ...process.env, TZ: zone }, stdio: 'pipe',
    });
  });
}

test('db pool config uses UTC conversion without opening a connection or reading .env', () => {
  const script = `
    const assert = require('node:assert/strict');
    require('dotenv').config = () => ({parsed:{}});
    let options;
    require('mysql2/promise').createPool = value => { options=value; return {async getConnection(){throw new Error('not used');}}; };
    Object.assign(process.env,{DB_HOST:'127.0.0.1',DB_PORT:'3307',DB_USER:'test_app',DB_PASSWORD:'fictional',DB_NAME:'driver_monitoring_dev'});
    require('./db').getPool();
    assert.equal(options.timezone,'Z');
  `;
  execFileSync(process.execPath, ['-e', script], {cwd:__dirname,stdio:'pipe'});
});
