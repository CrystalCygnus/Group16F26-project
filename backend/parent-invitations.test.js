const test = require('node:test');
const assert = require('node:assert/strict');
const { createParentInvitationService, createParentInvitationWorkflow,
  hashInvitationToken } = require('./parent-invitations');
const { createApp } = require('./server');

const fixedNow = new Date('2026-11-06T12:00:00.000Z');
const fixedToken = '0123456789abcdefghijklmnopqrstuvwxyz-SECURE-TOKEN';

function serviceFixture(repositoryOverrides = {}) {
  const calls = [];
  const repository = {
    async createPendingInvitation(input) {
      calls.push(input);
      return { invitationId: 34 };
    },
    ...repositoryOverrides,
  };
  return {
    calls,
    service: createParentInvitationService({
      repository, tokenFactory: () => fixedToken, now: () => fixedNow,
    }),
  };
}

test('success normalizes email, stores only a token hash and keeps raw token internal', async () => {
  const { service, calls } = serviceFixture();
  const result = await service({
    driverId: 1, parentEmail: '  Parent@Example.COM ', consentGiven: true,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    driverId: 1,
    parentEmail: 'parent@example.com',
    tokenHash: hashInvitationToken(fixedToken),
    consentGivenAt: fixedNow,
    expiresAt: new Date('2026-11-07T12:00:00.000Z'),
  });
  assert.equal(JSON.stringify(calls[0]).includes(fixedToken), false);
  assert.equal(result.delivery.token, fixedToken);
  assert.deepEqual(result.invitation, {
    invitationId: 34,
    driverId: 1,
    parentEmail: 'parent@example.com',
    status: 'Pending',
    createdAt: '2026-11-06T12:00:00.000Z',
    expiresAt: '2026-11-07T12:00:00.000Z',
  });
});

for (const parentEmail of ['', 'parent', 'parent@', '@example.com',
  'parent@example', 'parent example@example.com', 123, null]) {
  test(`invalid email ${JSON.stringify(parentEmail)} returns 400 without repository access`, async () => {
    const { service, calls } = serviceFixture();
    await assert.rejects(
      service({ driverId: 1, parentEmail, consentGiven: true }), { status: 400 }
    );
    assert.equal(calls.length, 0);
  });
}

for (const consentGiven of [undefined, false, null, 1, 'true']) {
  test(`consent ${JSON.stringify(consentGiven)} is rejected before invitation creation`, async () => {
    const { service, calls } = serviceFixture();
    await assert.rejects(service({
      driverId: 1, parentEmail: 'parent@example.com', consentGiven,
    }), { status: 400, message: 'consentGiven must be explicitly true.' });
    assert.equal(calls.length, 0);
  });
}

test('duplicate pending invitation returns 409', async () => {
  const duplicate = Object.assign(new Error('A pending invitation already exists.'), { status: 409 });
  const { service } = serviceFixture({
    async createPendingInvitation() { throw duplicate; },
  });
  await assert.rejects(service({
    driverId: 1, parentEmail: 'parent@example.com', consentGiven: true,
  }), duplicate);
});

test('HTTP success returns invitation metadata but never token material', async () => {
  const { service } = serviceFixture();
  const workflow = createParentInvitationWorkflow({
    invitationService: service,
    emailService: { async sendInvitation() {} },
    repository: { async markInvitationSent() {} },
    now: () => fixedNow,
  });
  const app = createApp({ parentInvitationWorkflow: workflow });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/parent-invitations`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: 1, parentEmail: 'parent@example.com', consentGiven: true,
        }),
      }
    );
    assert.equal(response.status, 201);
    const text = await response.text();
    assert.equal(text.includes(fixedToken), false);
    assert.equal(text.includes(hashInvitationToken(fixedToken)), false);
    const body = JSON.parse(text);
    assert.equal(body.invitation.invitationId, 34);
    assert.equal(body.email.status, 'sandbox-accepted');
    assert.equal(body.delivery, undefined);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('HTTP missing consent returns 400 and does not call service repository', async () => {
  const { service, calls } = serviceFixture();
  const workflow = createParentInvitationWorkflow({
    invitationService: service,
    emailService: { async sendInvitation() {} },
    repository: { async markInvitationSent() {} },
  });
  const app = createApp({ parentInvitationWorkflow: workflow });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/parent-invitations`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driverId: 1, parentEmail: 'parent@example.com' }),
      }
    );
    assert.equal(response.status, 400);
    assert.equal(calls.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('workflow marks sent only after sandbox accepts the recipient', async () => {
  const order = [];
  const { service } = serviceFixture();
  const workflow = createParentInvitationWorkflow({
    invitationService: service,
    emailService: { async sendInvitation(input) {
      order.push('accepted');
      assert.equal(input.token, fixedToken);
    } },
    repository: { async markInvitationSent(id, sentAt) {
      order.push('marked');
      assert.equal(id, 34);
      assert.equal(sentAt, fixedNow);
    } },
    now: () => fixedNow,
  });
  const result = await workflow({
    driverId: 1, parentEmail: 'parent@example.com', consentGiven: true,
  });
  assert.deepEqual(order, ['accepted', 'marked']);
  assert.equal(result.email.status, 'sandbox-accepted');
  assert.equal(JSON.stringify(result).includes(fixedToken), false);
});

test('SMTP failure preserves Pending record and never marks it sent', async () => {
  let marked = false;
  const { service } = serviceFixture();
  const failure = Object.assign(new Error('safe delivery failure'), { status: 502 });
  const workflow = createParentInvitationWorkflow({
    invitationService: service,
    emailService: { async sendInvitation() { throw failure; } },
    repository: { async markInvitationSent() { marked = true; } },
  });
  await assert.rejects(workflow({
    driverId: 1, parentEmail: 'parent@example.com', consentGiven: true,
  }), failure);
  assert.equal(marked, false);
});

test('database mark failure reports uncertain delivery without token exposure', async () => {
  const { service } = serviceFixture();
  const workflow = createParentInvitationWorkflow({
    invitationService: service,
    emailService: { async sendInvitation() {} },
    repository: { async markInvitationSent() { throw new Error(`secret ${fixedToken}`); } },
  });
  await assert.rejects(workflow({
    driverId: 1, parentEmail: 'parent@example.com', consentGiven: true,
  }), error => error.status === 503 && !error.message.includes(fixedToken));
});

test('repository failure is tagged with the database save-or-retry stage', async () => {
  const databaseError = Object.assign(new Error('secret SQL details'), {
    code: 'ER_COLUMNACCESS_DENIED_ERROR',
  });
  const { service } = serviceFixture({
    async createPendingInvitation() { throw databaseError; },
  });
  await assert.rejects(service({
    driverId: 1, parentEmail: 'parent@example.com', consentGiven: true,
  }), error => error.failureStage === 'mysql-save-or-token-rotation');
});
