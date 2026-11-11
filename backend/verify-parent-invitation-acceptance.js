// Explicit opt-in Docker integration runner. No HTTP authentication bypass.
// Admin access stays inside the named container; application SQL uses 127.0.0.1:3307.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const container = 'driver-safety-db-mysql-1';
function admin(sql) {
  try {
    return execFileSync('docker', ['exec', '-i', container, 'bash', '-c',
      'export MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"; exec mysql -uroot --batch --skip-column-names driver_monitoring_dev'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    throw new Error('Docker administrator SQL failed; credentials and SQL output suppressed.');
  }
}
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '3307';
process.env.DB_NAME = 'driver_monitoring_dev';
const { getPool } = require('./db');
const { createParentInvitationRepository } = require('./parent-invitation-repository');
const { hashInvitationToken } = require('./parent-invitations');
const run = crypto.randomBytes(12).toString('hex');
const prefix = `acceptance-${run}`;
const parentEmail = `${prefix}-parent@example.invalid`;
const driverEmail = `${prefix}-driver@example.invalid`;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
function snapshot() {
  // Compare existing rows without logging account data, tokens or password hashes.
  return digest(admin('SELECT * FROM users ORDER BY user_id; SELECT * FROM parentinvitations ORDER BY invitation_id; SELECT * FROM parentdriverlinks ORDER BY parent_driver_link_id;'));
}
async function main() {
  const pool = getPool();
  let before;
  let driverId;
  let parentId;
  try {
    const [identity] = await pool.query('SELECT @@server_uuid AS uuid, CURRENT_USER() AS account, DATABASE() AS db, @@session.time_zone AS zone');
    assert.equal(identity[0].uuid, admin('SELECT @@server_uuid;'));
    assert.equal(identity[0].account, 'vehicle_link_app@%');
    assert.equal(identity[0].db, 'driver_monitoring_dev');
    assert.equal(identity[0].zone, '+00:00');
    console.log('PASS: Docker server UUID, app account, database and UTC session verified');
    await pool.query('SELECT token_hash, expires_at, accepted_at FROM parentinvitations WHERE 1=0');
    await pool.query('SELECT parent_driver_link_id, parent_id, driver_id FROM parentdriverlinks WHERE 1=0');
    before = snapshot();
    const ids = admin(`INSERT INTO users (full_name,email,password_hash,role) VALUES ('Fictional acceptance Driver','${driverEmail}','!not-a-login-hash','Driver'); SELECT LAST_INSERT_ID(); INSERT INTO users (full_name,email,password_hash,role) VALUES ('Fictional acceptance Parent','${parentEmail}','!not-a-login-hash','Parent'); SELECT LAST_INSERT_ID();`).split(/\s+/).map(Number);
    [driverId, parentId] = ids;
    assert.ok(ids.length === 2 && ids.every(id => Number.isSafeInteger(id) && id > 0));
    const repo = createParentInvitationRepository(() => pool);
    async function pending(label) {
      const tokenHash = hashInvitationToken(`${run}-${label}`);
      const now = new Date();
      const saved = await repo.createPendingInvitation({ driverId, parentEmail, tokenHash,
        consentGivenAt: now, expiresAt: new Date(now.getTime() + 86400000) });
      return { tokenHash, parentId, invitationId: saved.invitationId };
    }
    const first = await pending('concurrent');
    assert.equal(admin(`SELECT TIMESTAMPDIFF(SECOND, consent_given_at, expires_at) FROM parentinvitations WHERE invitation_id=${first.invitationId};`), '86400');
    const outcomes = await Promise.allSettled([repo.acceptInvitation(first), repo.acceptInvitation(first)]);
    assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(outcomes.find(r => r.status === 'rejected').reason.status, 409);
    assert.equal(admin(`SELECT status, accepted_at IS NOT NULL FROM parentinvitations WHERE invitation_id=${first.invitationId};`), 'Accepted\t1');
    assert.equal(admin(`SELECT COUNT(*) FROM parentdriverlinks WHERE parent_id=${parentId} AND driver_id=${driverId};`), '1');
    console.log('PASS: real concurrent acceptance: one success, one 409; link and Accepted timestamp committed; 24-hour expiry');
    await assert.rejects(repo.acceptInvitation(first), { status: 409 });
    await assert.rejects(pool.execute('INSERT INTO parentdriverlinks (parent_id,driver_id) VALUES (?,?)', [parentId, driverId]), { code: 'ER_DUP_ENTRY' });
    const duplicateHash = hashInvitationToken(`${run}-duplicate`);
    admin(`INSERT INTO parentinvitations (driver_id,parent_email,token_hash,consent_given_at,expires_at) VALUES (${driverId},'${parentEmail}','${duplicateHash}',CURRENT_TIMESTAMP,DATE_ADD(CURRENT_TIMESTAMP,INTERVAL 24 HOUR));`);
    await assert.rejects(repo.acceptInvitation({ tokenHash: duplicateHash, parentId }), { status: 409 });
    assert.equal(admin(`SELECT status FROM parentinvitations WHERE token_hash='${duplicateHash}';`), 'Pending');
    console.log('PASS: repeated invitation, existing association and database unique constraint reject duplicates');
    // Delete only this run's link and duplicate fixture to prepare the rollback case.
    admin(`DELETE FROM parentdriverlinks WHERE driver_id=${driverId} AND parent_id=${parentId}; DELETE FROM parentinvitations WHERE token_hash='${duplicateHash}' AND driver_id=${driverId};`);
    const rollback = await pending('rollback');
    // Inject a real MySQL constraint failure AFTER the real status UPDATE. No production code changes.
    const failingRepo = createParentInvitationRepository(() => ({ async getConnection() {
      const connection = await pool.getConnection();
      return {
        beginTransaction: () => connection.beginTransaction(),
        commit: () => connection.commit(), rollback: () => connection.rollback(),
        release: () => connection.release(), destroy: () => connection.destroy(),
        execute: (sql, params) => connection.execute(sql,
          sql.startsWith('INSERT INTO parentdriverlinks') ? [driverId, driverId] : params),
      };
    } }));
    await assert.rejects(failingRepo.acceptInvitation(rollback), { code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
    assert.equal(admin(`SELECT status, accepted_at IS NULL FROM parentinvitations WHERE invitation_id=${rollback.invitationId};`), 'Pending\t1');
    assert.equal(admin(`SELECT COUNT(*) FROM parentdriverlinks WHERE driver_id=${driverId};`), '0');
    await repo.acceptInvitation(rollback);
    console.log('PASS: real insert failure rolls back Accepted status and timestamp; retry succeeds');
    // Verify expiry without sleeping or changing database/global clocks.
    admin(`DELETE FROM parentdriverlinks WHERE driver_id=${driverId} AND parent_id=${parentId};`);
    const expired = await pending('expired');
    admin(`UPDATE parentinvitations SET created_at=DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 2 DAY), expires_at=DATE_SUB(CURRENT_TIMESTAMP,INTERVAL 1 DAY) WHERE invitation_id=${expired.invitationId};`);
    await assert.rejects(repo.acceptInvitation(expired), { status: 410 });
    console.log('PASS: expired Pending invitation rejected on MySQL UTC clock');
    const grants = admin("SHOW GRANTS FOR 'vehicle_link_app'@'%';");
    assert.doesNotMatch(grants, /ALL PRIVILEGES|GRANT OPTION|GRANT DELETE/);
    await assert.rejects(pool.query('SELECT password_hash FROM users WHERE 1=0'), { code: 'ER_COLUMNACCESS_DENIED_ERROR' });
    console.log('PASS: no broad privileges; password_hash SELECT remains denied');
  } finally {
    try {
      if (before) {
        // A unique random reserved-domain email scopes cleanup even after partial setup failure.
        admin(`START TRANSACTION; DELETE FROM parentdriverlinks WHERE driver_id IN (SELECT user_id FROM users WHERE email='${driverEmail}'); DELETE FROM parentinvitations WHERE driver_id IN (SELECT user_id FROM users WHERE email='${driverEmail}'); DELETE FROM users WHERE email IN ('${driverEmail}','${parentEmail}'); COMMIT;`);
        assert.equal(snapshot(), before, 'Existing row snapshot changed; inspect concurrent writers');
        console.log('PASS: fictional fixtures removed; existing users, invitations and associations unchanged');
      }
    } finally { await pool.end(); }
  }
}
main().catch(error => {
  console.error('FAIL:', error.code || error.name, error.code ? '' : error.message);
  process.exitCode = 1;
});
