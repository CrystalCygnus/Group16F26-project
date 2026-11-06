const test = require('node:test');
const assert = require('node:assert/strict');
const { createSmtpTransport } = require('./smtp-transport');

test('SMTP transport reads environment configuration without network access', () => {
  let options;
  const transport = { sendMail() {} };
  const result = createSmtpTransport({
    SMTP_HOST: 'sandbox.smtp.mailtrap.io', SMTP_PORT: '2525', SMTP_SECURE: 'false',
    SMTP_USER: 'placeholder-user', SMTP_PASSWORD: 'placeholder-password',
  }, { createTransport(input) { options = input; return transport; } });
  assert.equal(result, transport);
  assert.deepEqual(options, {
    host: 'sandbox.smtp.mailtrap.io', port: 2525, secure: false,
    auth: { user: 'placeholder-user', pass: 'placeholder-password' },
  });
});

test('missing SMTP credentials fail before a transport is created', () => {
  assert.throws(() => createSmtpTransport({
    SMTP_HOST: 'sandbox.smtp.mailtrap.io', SMTP_PORT: '2525', SMTP_SECURE: 'false',
  }, { createTransport() { throw new Error('must not run'); } }), { code: 'EMAIL_CONFIG' });
});
