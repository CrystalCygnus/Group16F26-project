-- Log out (POST /api/logout): minimum additional permission.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER
-- database/auth-permissions.sql.
--
-- This file does not create or alter an account and contains no credentials.
-- Run SHOW GRANTS first. Do not repeatedly execute GRANT after a disconnect;
-- reconnect and verify the effective grants before deciding whether to retry.

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- Logging out sets revoked_at on one session found by session_id. The WHERE clause
-- reads session_id and revoked_at, which auth-permissions.sql already allows.
-- Only revoked_at may be updated: tokens, owners and expiry cannot be changed, and
-- no DELETE is granted, so revoked sessions stay on record.
GRANT UPDATE (`revoked_at`)
    ON `driver_monitoring_dev`.`sessions`
    TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
