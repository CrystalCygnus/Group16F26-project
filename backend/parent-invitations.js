const crypto = require('node:crypto');

const INVITATION_LIFETIME_MS = 24 * 60 * 60 * 1000;

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

function normalizeParentEmail(value) {
  if (typeof value !== 'string') {
    throw apiError(400, 'parentEmail must be a valid email address.');
  }
  const email = value.trim().toLowerCase();
  // This intentionally performs practical API validation, not RFC mailbox parsing.
  if (
    email.length < 3 || email.length > 254 ||
    /[\u0000-\u001f\u007f]/.test(email) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw apiError(400, 'parentEmail must be a valid email address.');
  }
  return email;
}

function defaultTokenFactory() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashInvitationToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function createParentInvitationService({ repository, tokenFactory = defaultTokenFactory,
  now = () => new Date() }) {
  if (!repository?.createPendingInvitation) {
    throw new TypeError('A parent invitation repository is required.');
  }

  return async function createParentInvitation(input = {}) {
    const { driverId, consentGiven } = input;
    if (!Number.isSafeInteger(driverId) || driverId <= 0 || driverId > 4294967295) {
      throw apiError(400, 'driverId must be a positive integer up to 4294967295.');
    }
    if (consentGiven !== true) {
      throw apiError(400, 'consentGiven must be explicitly true.');
    }
    const parentEmail = normalizeParentEmail(input.parentEmail);
    const createdAt = now();
    const expiresAt = new Date(createdAt.getTime() + INVITATION_LIFETIME_MS);
    const deliveryToken = tokenFactory();
    if (typeof deliveryToken !== 'string' || deliveryToken.length < 32) {
      throw Object.assign(new Error('Invitation token generation failed.'), {
        code: 'TOKEN_GENERATION_FAILED', failureStage: 'token-generation',
      });
    }
    const tokenHash = hashInvitationToken(deliveryToken);

    // The repository receives the hash only. The raw token remains in memory for
    // Task #37 and is deliberately excluded from the HTTP response.
    let saved;
    try {
      saved = await repository.createPendingInvitation({
        driverId, parentEmail, tokenHash, consentGivenAt: createdAt, expiresAt,
      });
    } catch (error) {
      if (!error.failureStage) error.failureStage = 'mysql-save-or-token-rotation';
      throw error;
    }

    return {
      invitation: {
        invitationId: saved.invitationId,
        driverId,
        parentEmail,
        status: 'Pending',
        createdAt: createdAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
      delivery: { parentEmail, token: deliveryToken },
    };
  };
}

function createParentInvitationWorkflow({ invitationService, emailService, repository,
  now = () => new Date() }) {
  if (typeof invitationService !== 'function' || !emailService?.sendInvitation
      || !repository?.markInvitationSent) {
    throw new TypeError('Invitation, email and repository services are required.');
  }
  return async function createAndSendParentInvitation(input) {
    const result = await invitationService(input);
    try {
      await emailService.sendInvitation({
        parentEmail: result.delivery.parentEmail,
        token: result.delivery.token,
        expiresAt: result.invitation.expiresAt,
      });
    } catch (error) {
      if (!error.failureStage) error.failureStage = 'smtp-send';
      throw error;
    }
    const sentAt = now();
    try {
      await repository.markInvitationSent(result.invitation.invitationId, sentAt);
    } catch {
      throw Object.assign(new Error(
        'The sandbox may have accepted the email, but its database status could not be recorded.'
      ), {
        status: 503, code: 'EMAIL_STATUS_UPDATE_FAILED',
        failureStage: 'mysql-sent-at-update',
      });
    }
    return {
      invitation: { ...result.invitation, sentAt: sentAt.toISOString() },
      email: { status: 'sandbox-accepted' },
    };
  };
}

module.exports = {
  createParentInvitationAcceptanceService,
  createParentInvitationService,
  createParentInvitationWorkflow,
  hashInvitationToken,
  normalizeParentEmail,
};

function createParentInvitationAcceptanceService({ repository }) {
  return async function acceptParentInvitation(input = {}, principal) {
    // principal must come from server-side authentication, never request JSON.
    if (!Number.isSafeInteger(principal?.userId) || principal.userId <= 0 ||
        principal.userId > 4294967295) {
      throw apiError(401, 'Authentication is required to accept an invitation.');
    }
    const token = input?.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw apiError(400, 'Invalid invitation token.');
    }
    return repository.acceptInvitation({
      tokenHash: hashInvitationToken(token), parentId: principal.userId,
    });
  };
}
