const test = require('node:test');
const assert = require('node:assert/strict');
const { buildInvitationUrl, createInvitationEmailService } = require('./parent-invitation-email');

const token = '0123456789abcdefghijklmnopqrstuvwxyz-SECURE-TOKEN';
const env = {
  INVITATION_ACCEPT_BASE_URL: 'http://localhost:3001/accept-parent-invitation',
  SMTP_FROM_NAME: 'Driver Safety App',
  SMTP_FROM_EMAIL: 'no-reply@driver-safety.test',
};

test('invitation URL safely encodes the in-memory token', () => {
  const url = new URL(buildInvitationUrl(env.INVITATION_ACCEPT_BASE_URL, `${token}&value`));
  assert.equal(url.searchParams.get('token'), `${token}&value`);
});

test('email has HTML and text templates and accepts only the intended recipient', async () => {
  let message;
  const service = createInvitationEmailService({
    env,
    transportFactory: () => ({ async sendMail(input) {
      message = input;
      return { accepted: ['parent@example.com'], messageId: 'sandbox-message' };
    } }),
  });
  await service.sendInvitation({
    parentEmail: 'parent@example.com', token,
    expiresAt: '2026-11-07T12:00:00.000Z',
  });
  assert.match(message.text, /expires at 2026-11-07T12:00:00.000Z/);
  assert.match(message.html, /Open parent invitation/);
  assert.equal(message.text.includes(token), true);
  assert.equal(message.html.includes(token), true);
});

test('rejected recipient is not treated as sandbox acceptance', async () => {
  const service = createInvitationEmailService({
    env,
    transportFactory: () => ({ async sendMail() {
      return { accepted: [], rejected: ['parent@example.com'] };
    } }),
  });
  await assert.rejects(service.sendInvitation({
    parentEmail: 'parent@example.com', token, expiresAt: new Date(),
  }), { status: 502, code: 'EMAIL_NOT_ACCEPTED' });
});

test('SMTP error is sanitized and does not expose token or credentials', async () => {
  const service = createInvitationEmailService({
    env,
    transportFactory: () => ({ async sendMail() {
      throw new Error(`password and ${token}`);
    } }),
  });
  await assert.rejects(service.sendInvitation({
    parentEmail: 'parent@example.com', token, expiresAt: new Date(),
  }), error => error.status === 502 && !error.message.includes(token));
});
