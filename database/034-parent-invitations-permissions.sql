-- Azure Boards Task #36: minimum additional permissions.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER:
--   1. database/034-parent-invitations.sql completed successfully, and
--   2. both SHOW CREATE TABLE results were reviewed.
--
-- This file does not create or alter an account and contains no credentials.
-- Run SHOW GRANTS first. Do not repeatedly execute GRANT after a disconnect;
-- reconnect and verify the effective grants before deciding whether to retry.

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- Required to find an already registered Parent by the normalized email.
GRANT SELECT (`email`)
    ON `driver_monitoring_dev`.`users`
    TO 'vehicle_link_app'@'localhost';

-- Required only to determine whether the Parent is already linked.
GRANT SELECT (`parent_driver_link_id`, `parent_id`, `driver_id`)
    ON `driver_monitoring_dev`.`parentdriverlinks`
    TO 'vehicle_link_app'@'localhost';

-- Task #36 can read only the fields needed for duplicate detection and can
-- insert only the invitation fields produced by the API. It cannot SELECT the
-- token hash and receives no UPDATE or DELETE permission on this table.
GRANT SELECT (`invitation_id`, `driver_id`, `parent_email`, `status`),
      INSERT (`driver_id`, `parent_email`, `token_hash`, `status`,
              `consent_given_at`, `expires_at`)
    ON `driver_monitoring_dev`.`parentinvitations`
    TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
