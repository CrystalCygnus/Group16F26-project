function emailError(message, code = 'EMAIL_DELIVERY_FAILED') {
  return Object.assign(new Error(message), { code, status: 502 });
}

function buildInvitationUrl(baseUrl, token) {
  if (typeof token !== 'string' || token.length < 32) throw emailError('Invalid invitation token.');
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw Object.assign(new Error('Invalid INVITATION_ACCEPT_BASE_URL configuration.'), {
      code: 'EMAIL_CONFIG', status: 503,
    });
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw Object.assign(new Error('Invitation URL must use HTTP or HTTPS.'), {
      code: 'EMAIL_CONFIG', status: 503,
    });
  }
  url.searchParams.set('token', token);
  return url.toString();
}

function createInvitationEmailService({ transportFactory, env = process.env }) {
  if (typeof transportFactory !== 'function') throw new TypeError('transportFactory is required.');

  return {
    async sendInvitation({ parentEmail, token, expiresAt }) {
      const invitationUrl = buildInvitationUrl(env.INVITATION_ACCEPT_BASE_URL, token);
      const fromName = env.SMTP_FROM_NAME?.trim();
      const fromEmail = env.SMTP_FROM_EMAIL?.trim();
      if (!fromName || !fromEmail) {
        throw Object.assign(new Error('Email sender configuration is incomplete.'), {
          code: 'EMAIL_CONFIG', status: 503,
        });
      }
      const expiryText = new Date(expiresAt).toISOString();
      const subject = 'Driver Safety parent invitation';
      const text = [
        'You have been invited to view a driver\'s safety information.',
        '',
        `Open this invitation link: ${invitationUrl}`,
        `This invitation expires at ${expiryText}.`,
        '',
        'If you were not expecting this invitation, you can ignore this message.',
      ].join('\n');
      const escapedUrl = invitationUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      const html = `<p>You have been invited to view a driver's safety information.</p>
<p><a href="${escapedUrl}">Open parent invitation</a></p>
<p>This invitation expires at ${expiryText}.</p>
<p>If you were not expecting this invitation, you can ignore this message.</p>`;

      let info;
      try {
        info = await transportFactory().sendMail({
          from: { name: fromName, address: fromEmail },
          to: parentEmail,
          subject,
          text,
          html,
        });
      } catch {
        throw emailError('Invitation was saved, but the sandbox SMTP service did not accept it.');
      }

      const accepted = Array.isArray(info?.accepted)
        && info.accepted.some(address => String(address).toLowerCase() === parentEmail.toLowerCase());
      if (!accepted) {
        throw emailError('Invitation was saved, but the sandbox SMTP service did not accept it.',
          'EMAIL_NOT_ACCEPTED');
      }
      return { messageId: info.messageId || null };
    },
  };
}

module.exports = { buildInvitationUrl, createInvitationEmailService };
