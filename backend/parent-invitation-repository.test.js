const test = require('node:test');
const assert = require('node:assert/strict');
const { createParentInvitationRepository } = require('./parent-invitation-repository');

function fixture(results) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      const result = results.shift();
      if (result instanceof Error) throw result;
      assert.notEqual(result, undefined, 'Unexpected database call');
      return [result];
    },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    destroy() { calls.push('destroy'); },
    release() { calls.push('release'); },
  };
  const pool = {
    async getConnection() { return connection; },
    async execute(sql, params) { return connection.execute(sql, params); },
  };
  return {
    calls,
    repository: createParentInvitationRepository(() => pool),
  };
}

const input = {
  driverId: 1,
  parentEmail: 'parent@example.com',
  tokenHash: 'a'.repeat(64),
  consentGivenAt: new Date('2026-11-06T12:00:00.000Z'),
  expiresAt: new Date('2026-11-07T12:00:00.000Z'),
};
const fixedNow = new Date('2026-11-06T12:00:00.000Z');

test('repository locks Driver, checks links and duplicates, then inserts only token hash', async () => {
  const { repository, calls } = fixture([
    [{ user_id: 1, role: 'Driver' }],
    [],
    [],
    { insertId: 34 },
  ]);
  assert.deepEqual(await repository.createPendingInvitation(input), { invitationId: 34 });
  assert.match(calls[1].sql, /users.*FOR UPDATE/);
  assert.deepEqual(calls[1].params, [1]);
  assert.match(calls[2].sql, /users WHERE email = \? FOR SHARE/);
  assert.match(calls[3].sql, /parentinvitations/);
  assert.deepEqual(calls[3].params, [1, 'parent@example.com']);
  assert.match(calls[4].sql, /^INSERT INTO parentinvitations/);
  assert.deepEqual(calls[4].params, [
    1, 'parent@example.com', 'a'.repeat(64),
    input.consentGivenAt, input.expiresAt,
  ]);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

for (const [name, results, status] of [
  ['missing Driver', [[]], 404],
  ['non-Driver user', [[{ user_id: 1, role: 'Parent' }]], 422],
  ['email owned by non-Parent', [
    [{ user_id: 1, role: 'Driver' }], [{ user_id: 2, role: 'Driver' }],
  ], 422],
  ['already linked Parent', [
    [{ user_id: 1, role: 'Driver' }], [{ user_id: 2, role: 'Parent' }],
    [{ parent_driver_link_id: 8 }],
  ], 409],
  ['duplicate Pending invitation', [
    [{ user_id: 1, role: 'Driver' }], [], [{ invitation_id: 9, sent_at: fixedNow }],
  ], 409],
]) {
  test(`${name} rolls back without inserting`, async () => {
    const { repository, calls } = fixture(results);
    await assert.rejects(repository.createPendingInvitation(input), { status });
    assert.equal(calls.some(call => call.sql?.startsWith('INSERT')), false);
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
  });
}

test('database insertion failure rolls back and releases the connection', async () => {
  const failure = new Error('simulated database failure');
  const { repository, calls } = fixture([
    [{ user_id: 1, role: 'Driver' }], [], [], failure,
  ]);
  await assert.rejects(repository.createPendingInvitation(input), failure);
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('unsent Pending invitation safely rotates its token hash for retry', async () => {
  const { repository, calls } = fixture([
    [{ user_id: 1, role: 'Driver' }], [], [{ invitation_id: 9, sent_at: null }],
    { affectedRows: 1 },
  ]);
  assert.deepEqual(await repository.createPendingInvitation(input), {
    invitationId: 9, retried: true,
  });
  assert.match(calls[4].sql, /^UPDATE parentinvitations SET token_hash/);
  assert.deepEqual(calls[4].params, ['a'.repeat(64), input.expiresAt, 9]);
  assert.equal(calls.some(call => call.sql?.startsWith('INSERT')), false);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('markInvitationSent updates only an unsent Pending invitation', async () => {
  const { repository, calls } = fixture([{ affectedRows: 1 }]);
  const sentAt = new Date('2026-11-06T12:01:00.000Z');
  await repository.markInvitationSent(34, sentAt);
  assert.match(calls[0].sql, /status = 'Pending' AND sent_at IS NULL/);
  assert.deepEqual(calls[0].params, [sentAt, 34]);
});

test('markInvitationSent fails when no eligible row was updated', async () => {
  const { repository } = fixture([{ affectedRows: 0 }]);
  await assert.rejects(repository.markInvitationSent(34, fixedNow));
});
