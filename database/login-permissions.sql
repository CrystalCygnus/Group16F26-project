-- Log in (POST /api/login): minimum additional permissions.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER:
--   1. database/sessions.sql completed successfully, and
--   2. its SHOW CREATE TABLE result was reviewed.
--
-- This file does not create or alter an account and contains no credentials.
-- Run SHOW GRANTS first. Do not repeatedly execute GRANT after a disconnect;
-- reconnect and verify the effective grants before deciding whether to retry.

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- The login query reads exactly these columns of the one account being logged in.
-- password_hash is the sensitive one: it is read only to verify the password
-- (scrypt) inside the API and is never returned to the client or logged.
GRANT SELECT (`user_id`, `full_name`, `email`, `password_hash`, `role`)
    ON `driver_monitoring_dev`.`users`
    TO 'vehicle_link_app'@'localhost';

-- Creating a session inserts these three columns. session_id and created_at have
-- defaults, and expires_at is computed by the INSERT itself. No SELECT, UPDATE or
-- DELETE on sessions is granted by this file.
GRANT INSERT (`user_id`, `token_hash`, `expires_at`)
    ON `driver_monitoring_dev`.`sessions`
    TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
