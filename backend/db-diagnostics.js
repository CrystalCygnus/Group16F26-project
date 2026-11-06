// Never log error.message, sqlMessage, sql, stack, or connection configuration.
function safeDatabaseError(error) {
  return {
    code: typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code)
      ? error.code : null,
    errno: Number.isInteger(error?.errno) ? error.errno : null,
    sqlState: typeof error?.sqlState === 'string' && /^[A-Z0-9]{5}$/.test(error.sqlState)
      ? error.sqlState : null,
  };
}

const SAFE_INVITATION_MESSAGES = Object.freeze({
  'mysql-save-or-token-rotation': 'Database save or retry preparation failed.',
  'smtp-configuration': 'Email configuration is incomplete or invalid.',
  'smtp-send': 'SMTP provider did not accept the invitation.',
  'mysql-sent-at-update': 'Email status database update failed.',
  'token-generation': 'Invitation token generation failed.',
  unknown: 'Unexpected parent invitation failure.',
});

function safeInvitationDiagnostic(error) {
  let stage = typeof error?.failureStage === 'string' ? error.failureStage : 'unknown';
  if (error?.code === 'EMAIL_CONFIG') stage = 'smtp-configuration';
  if (!Object.hasOwn(SAFE_INVITATION_MESSAGES, stage)) stage = 'unknown';
  const database = safeDatabaseError(error);
  return {
    stage,
    code: database.code || (
      typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code)
        ? error.code : null
    ),
    message: SAFE_INVITATION_MESSAGES[stage],
  };
}

module.exports = { safeDatabaseError, safeInvitationDiagnostic };
