-- Edit profile (PATCH /api/me): minimum additional permission.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER
-- database/login-permissions.sql (it already allows reading password_hash, which the endpoint
-- uses to check the current password before an email or password change).
--
-- This file does not create or alter an account and contains no credentials.
-- Run SHOW GRANTS first. Do not repeatedly execute GRANT after a disconnect;
-- reconnect and verify the effective grants before deciding whether to retry.

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- The endpoint updates only these three columns of the signed-in account's own row
-- (WHERE user_id = ?). role and user_id cannot be changed through it, and no INSERT or
-- DELETE on users is added by this file. password_hash is the sensitive one: it is only ever
-- written as a fresh scrypt hash computed inside the API.
GRANT UPDATE (`full_name`, `email`, `password_hash`)
    ON `driver_monitoring_dev`.`users`
    TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
