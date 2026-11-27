const nodemailer = require('nodemailer');

function required(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(`Missing ${name} configuration.`), { code: 'EMAIL_CONFIG' });
  }
  return value.trim();
}

function createSmtpTransport(env = process.env, mailer = nodemailer) {
  const port = Number(required(env, 'SMTP_PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw Object.assign(new Error('Invalid SMTP_PORT configuration.'), { code: 'EMAIL_CONFIG' });
  }
  if (!['true', 'false'].includes(env.SMTP_SECURE)) {
    throw Object.assign(new Error('SMTP_SECURE must be true or false.'), { code: 'EMAIL_CONFIG' });
  }

  return mailer.createTransport({
    host: required(env, 'SMTP_HOST'),
    port,
    secure: env.SMTP_SECURE === 'true',
    auth: {
      user: required(env, 'SMTP_USER'),
      pass: required(env, 'SMTP_PASSWORD'),
    },
  });
}

module.exports = { createSmtpTransport };
