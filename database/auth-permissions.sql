-- Authentication middleware (GET /api/me and future protected routes): minimum
-- additional permissions.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER
-- database/login-permissions.sql.
--
-- This file does not create or alter an account and contains no credentials.
-- Run SHOW GRANTS first. Do not repeatedly execute GRANT after a disconnect;
-- reconnect and verify the effective grants before deciding whether to retry.

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- The middleware finds a session by the SHA-256 digest of the presented token and
-- checks that it is neither revoked nor expired. It joins users, whose columns
-- (user_id, full_name, email, role) were already granted by login-permissions.sql.
-- No UPDATE or DELETE on sessions is granted by this file.
GRANT SELECT (`session_id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`)
    ON `driver_monitoring_dev`.`sessions`
    TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
