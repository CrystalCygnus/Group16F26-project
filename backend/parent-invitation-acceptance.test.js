const test = require('node:test');
const assert = require('node:assert/strict');
const { createParentInvitationAcceptanceService, hashInvitationToken } = require('./parent-invitations');
const { createParentInvitationRepository } = require('./parent-invitation-repository');
const { createApp } = require('./server');
const token = 'a'.repeat(43);
const input = { tokenHash: hashInvitationToken(token), parentId: 2 };
const invitation = { invitation_id: 8, driver_id: 1, parent_email: 'parent@example.com', status: 'Pending', accepted_at: null };
function results(overrides = {}) {
  const rows = [[{ driver_id: 1 }], [{ user_id: 1, role: 'Driver' }],
    [{ user_id: 2, role: 'Parent', email: 'Parent@Example.com' }],
    [{ ...invitation }], [], { affectedRows: 1 }, { insertId: 9 }];
  for (const [index, value] of Object.entries(overrides)) rows[index] = value;
  return rows;
}
function fixture(rows) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      const row = rows.shift();
      assert.notEqual(row, undefined);
      if (row instanceof Error) throw row;
      return [row];
    },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    destroy() { calls.push('destroy'); },
  };
  return { calls, repository: createParentInvitationRepository(() => ({ async getConnection() { return connection; } })) };
}
test('acceptance hashes token and ignores caller account IDs', async () => {
  let saved;
  const accept = createParentInvitationAcceptanceService({ repository: { async acceptInvitation(value) { saved = value; } } });
  await accept({ token, parentId: 100, driverId: 100 }, { userId: 2 });
  assert.deepEqual(saved, input);
  await assert.rejects(accept({ token, parentId: 2 }), { status: 401 });
  for (const invalid of [null, '', 'x', {}, token + ' ', 'a'.repeat(10000)]) {
    await assert.rejects(accept({ token: invalid }, { userId: 2 }), { status: 400 });
  }
});
test('acceptance atomically updates status and creates the correct association', async () => {
  const { repository, calls } = fixture(results());
  assert.deepEqual(await repository.acceptInvitation(input), {
    invitation: { invitationId: 8, status: 'Accepted' },
    link: { parentDriverLinkId: 9, parentId: 2, driverId: 1 },
  });
  assert.match(calls[2].sql, /users.*FOR UPDATE/);
  assert.match(calls[4].sql, /FOR UPDATE/);
  assert.match(calls[6].sql, /expires_at > CURRENT_TIMESTAMP/);
  assert.match(calls[6].sql, /accepted_at = CURRENT_TIMESTAMP/);
  assert.deepEqual(calls[7].params, [2, 1]);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});
for (const [name, overrides, status] of [
  ['unknown token', { 0: [] }, 400],
  ['rotated token', { 3: [] }, 400],
  ['invalid Driver', { 1: [] }, 422],
  ['missing Parent', { 2: [] }, 403],
  ['wrong role', { 2: [{ role: 'Driver' }] }, 403],
  ['wrong Parent', { 2: [{ role: 'Parent', email: 'other@example.com' }] }, 403],
  ['already accepted', { 3: [{ ...invitation, status: 'Accepted' }] }, 409],
  ['accepted timestamp', { 3: [{ ...invitation, accepted_at: new Date() }] }, 409],
  ['expired status', { 3: [{ ...invitation, status: 'Expired' }] }, 410],
  ['revoked', { 3: [{ ...invitation, status: 'Revoked' }] }, 400],
  ['duplicate association', { 4: [{ parent_driver_link_id: 9 }] }, 409],
  ['UTC expiry reached including exact boundary', { 5: { affectedRows: 0 } }, 410],
  ['unique constraint conflict', { 6: Object.assign(new Error('duplicate'), { code: 'ER_DUP_ENTRY' }) }, 409],
]) {
  test(`${name} rolls back`, async () => {
    const { repository, calls } = fixture(results(overrides));
    await assert.rejects(repository.acceptInvitation(input), { status });
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    assert.equal(calls.includes('commit'), false);
  });
}
test('insert failure after status update rolls back both operations', async () => {
  const failure = new Error('database unavailable');
  const { repository, calls } = fixture(results({ 6: failure }));
  await assert.rejects(repository.acceptInvitation(input), failure);
  assert.match(calls[6].sql, /UPDATE parentinvitations/);
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});
test('HTTP defaults to 401 even when supplied identity headers and IDs', async () => {
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/parent-invitations/accept`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User-Id': '2', Authorization: 'Bearer fake' },
      body: JSON.stringify({ token, parentId: 2, driverId: 1, user: { userId: 2 } }),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Authentication is required to accept an invitation.' });
  } finally { await new Promise(resolve => server.close(resolve)); }
});
for (const status of [200, 400, 403, 409, 410, 422, 503]) {
  test(`authenticated HTTP acceptance maps ${status}`, async () => {
    const accept = createParentInvitationAcceptanceService({ repository: {
      async acceptInvitation(value) {
        assert.deepEqual(value, input);
        if (status !== 200) throw Object.assign(new Error('safe failure'), { status });
        return { invitation: { invitationId: 8, status: 'Accepted' } };
      },
    } });
    const server = createApp({ resolveAuthenticatedUser: async () => ({ userId: 2 }), parentInvitationAcceptance: accept }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/parent-invitations/accept`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      });
      assert.equal(response.status, status);
      assert.equal((await response.text()).includes(token), false);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });
}

test('concurrent acceptances serialize on Driver lock: one commit, one conflict', async () => {
  let tail = Promise.resolve();
  let status = 'Pending';
  let links = 0;
  let commits = 0;
  let rollbacks = 0;
  const pool = { async getConnection() {
    let unlock;
    return {
      async beginTransaction() {},
      async execute(sql) {
        if (sql.startsWith('SELECT driver_id')) return [[{ driver_id: 1 }]];
        if (sql.includes('FROM users') && sql.includes('FOR UPDATE')) {
          const previous = tail;
          tail = new Promise(resolve => { unlock = resolve; });
          await previous;
          return [[{ user_id: 1, role: 'Driver' }]];
        }
        if (sql.includes('FROM users')) return [[{ user_id: 2, role: 'Parent', email: invitation.parent_email }]];
        if (sql.includes('FROM parentinvitations')) return [[{ ...invitation, status }]];
        if (sql.includes('FROM parentdriverlinks')) return [links ? [{ parent_driver_link_id: 9 }] : []];
        if (sql.startsWith('UPDATE')) { status = 'Accepted'; return [{ affectedRows: 1 }]; }
        if (sql.startsWith('INSERT')) { links++; return [{ insertId: 9 }]; }
        assert.fail('Unexpected query');
      },
      async commit() { commits++; unlock(); },
      async rollback() { rollbacks++; unlock?.(); },
      release() {}, destroy() {},
    };
  } };
  const repository = createParentInvitationRepository(() => pool);
  const outcomes = await Promise.allSettled([
    repository.acceptInvitation(input), repository.acceptInvitation(input),
  ]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(result => result.status === 'rejected').reason.status, 409);
  assert.equal(links, 1);
  assert.equal(commits, 1);
  assert.equal(rollbacks, 1);
});
