-- Registration (POST /api/register): minimum additional permission.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY.
--
-- This file does not create or alter an account, table or row, and contains no
-- credentials. Run SHOW GRANTS first. Do not repeatedly execute GRANT after a
-- disconnect; reconnect and verify the effective grants before deciding to retry.

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- The API inserts exactly these four columns. user_id is AUTO_INCREMENT and
-- created_at has a default, so no other column privilege is needed.
-- Duplicate emails are detected by the existing UNIQUE KEY uq_users_email, so no
-- extra SELECT privilege is required for registration.
GRANT INSERT (`full_name`, `email`, `password_hash`, `role`)
    ON `driver_monitoring_dev`.`users`
    TO 'vehicle_link_app'@'localhost';

-- No UPDATE or DELETE on users is granted for registration. Only an
-- application-generated scrypt hash is ever written to password_hash.
SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
