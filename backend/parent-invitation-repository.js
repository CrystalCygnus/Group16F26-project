function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

function createParentInvitationRepository(getPool) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return {
    async acceptInvitation({ tokenHash, parentId }) {
      const connection = await getPool().getConnection();
      try {
        await connection.beginTransaction();
        // Discover the Driver, then follow the existing Driver-first lock order.
        // Re-read the token under a lock: sending may rotate it while we wait.
        const [candidates] = await connection.execute(
          'SELECT driver_id FROM parentinvitations WHERE token_hash = ?', [tokenHash]
        );
        if (!candidates.length) throw apiError(400, 'Invalid invitation token.');
        const driverId = candidates[0].driver_id;
        const [drivers] = await connection.execute(
          'SELECT user_id, role FROM users WHERE user_id = ? FOR UPDATE', [driverId]
        );
        if (!drivers.length || drivers[0].role !== 'Driver') {
          throw apiError(422, 'Invitation Driver account is invalid.');
        }
        const [parents] = await connection.execute(
          'SELECT user_id, role, email FROM users WHERE user_id = ? FOR SHARE', [parentId]
        );
        if (!parents.length || parents[0].role !== 'Parent') {
          throw apiError(403, 'A valid Parent account is required.');
        }
        const [invitations] = await connection.execute(
          `SELECT invitation_id, driver_id, parent_email, status, accepted_at
           FROM parentinvitations WHERE token_hash = ? FOR UPDATE`, [tokenHash]
        );
        const invitation = invitations[0];
        if (!invitation || invitation.driver_id !== driverId) {
          throw apiError(400, 'Invalid invitation token.');
        }
        if (parents[0].email.trim().toLowerCase() !== invitation.parent_email.trim().toLowerCase()) {
          throw apiError(403, 'This invitation belongs to another Parent.');
        }
        if (invitation.status === 'Accepted' || invitation.accepted_at !== null) {
          throw apiError(409, 'Invitation has already been accepted.');
        }
        if (invitation.status === 'Expired') throw apiError(410, 'Invitation has expired.');
        if (invitation.status !== 'Pending') throw apiError(400, 'Invalid invitation token.');
        const [links] = await connection.execute(
          `SELECT parent_driver_link_id FROM parentdriverlinks
           WHERE driver_id = ? AND parent_id = ? FOR SHARE`, [driverId, parentId]
        );
        if (links.length) throw apiError(409, 'This Parent is already linked to the Driver.');
        // Evaluate expiry on the database UTC clock AFTER waiting for locks.
        const [updated] = await connection.execute(
          `UPDATE parentinvitations SET status = 'Accepted', accepted_at = CURRENT_TIMESTAMP
           WHERE invitation_id = ? AND status = 'Pending' AND accepted_at IS NULL
             AND expires_at > CURRENT_TIMESTAMP`, [invitation.invitation_id]
        );
        if (updated.affectedRows !== 1) throw apiError(410, 'Invitation has expired.');
        const [inserted] = await connection.execute(
          'INSERT INTO parentdriverlinks (parent_id, driver_id) VALUES (?, ?)', [parentId, driverId]
        );
        await connection.commit();
        return {
          invitation: { invitationId: invitation.invitation_id, status: 'Accepted' },
          link: { parentDriverLinkId: inserted.insertId, parentId, driverId },
        };
      } catch (error) {
        try { await connection.rollback(); } catch { connection.destroy(); }
        if (error.code === 'ER_DUP_ENTRY') {
          throw apiError(409, 'This Parent is already linked to the Driver.');
        }
        throw error;
      } finally {
        connection.release();
      }
    },

    async createPendingInvitation({ driverId, parentEmail, tokenHash,
      consentGivenAt, expiresAt }) {
      const connection = await getPool().getConnection();
      try {
        await connection.beginTransaction();

        // Match the vehicle API's writer convention: lock the Driver first.
        // This serializes invitations from the same Driver and prevents duplicate
        // Pending rows when every invitation writer follows this rule.
        const [drivers] = await connection.execute(
          'SELECT user_id, role FROM users WHERE user_id = ? FOR UPDATE', [driverId]
        );
        if (!drivers.length) throw apiError(404, 'Driver not found.');
        if (drivers[0].role !== 'Driver') throw apiError(422, 'User is not a Driver.');

        // A Parent may be invited before registration. If the email already has
        // an account, use it to prevent an existing Parent-Driver link.
        const [accounts] = await connection.execute(
          'SELECT user_id, role FROM users WHERE email = ? FOR SHARE', [parentEmail]
        );
        if (accounts.length && accounts[0].role !== 'Parent') {
          throw apiError(422, 'parentEmail does not belong to a Parent account.');
        }
        if (accounts.length) {
          const [links] = await connection.execute(
            `SELECT parent_driver_link_id FROM parentdriverlinks
             WHERE driver_id = ? AND parent_id = ? FOR SHARE`,
            [driverId, accounts[0].user_id]
          );
          if (links.length) throw apiError(409, 'This Parent is already linked to the Driver.');
        }

        const [pending] = await connection.execute(
          `SELECT invitation_id, sent_at FROM parentinvitations
           WHERE driver_id = ? AND parent_email = ? AND status = 'Pending'
           FOR UPDATE`,
          [driverId, parentEmail]
        );
        if (pending.length) {
          if (pending[0].sent_at !== null) {
            throw apiError(409, 'A pending invitation has already been accepted by the email sandbox.');
          }
          const [retryResult] = await connection.execute(
            `UPDATE parentinvitations SET token_hash = ?, expires_at = ?
             WHERE invitation_id = ? AND sent_at IS NULL`,
            [tokenHash, expiresAt, pending[0].invitation_id]
          );
          if (retryResult.affectedRows !== 1) {
            throw new Error('Invitation retry could not be prepared.');
          }
          await connection.commit();
          return { invitationId: pending[0].invitation_id, retried: true };
        }

        const [result] = await connection.execute(
          `INSERT INTO parentinvitations
             (driver_id, parent_email, token_hash, status, consent_given_at, expires_at)
           VALUES (?, ?, ?, 'Pending', ?, ?)`,
          [driverId, parentEmail, tokenHash, consentGivenAt, expiresAt]
        );
        await connection.commit();
        return { invitationId: result.insertId };
      } catch (error) {
        try {
          await connection.rollback();
        } catch {
          connection.destroy();
        }
        throw error;
      } finally {
        connection.release();
      }
    },

    async markInvitationSent(invitationId, sentAt) {
      const [result] = await getPool().execute(
        `UPDATE parentinvitations SET sent_at = ?
         WHERE invitation_id = ? AND status = 'Pending' AND sent_at IS NULL`,
        [sentAt, invitationId]
      );
      if (result.affectedRows !== 1) {
        throw new Error('Invitation sent status could not be updated.');
      }
    },
  };
}

module.exports = { createParentInvitationRepository };
