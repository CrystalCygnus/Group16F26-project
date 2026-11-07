-- AB#64: OPTIONAL, ADMINISTRATOR ONLY. Run after 002-current-features.sql.
-- Prepared contract for future Driver/Parent registration and login, not proof
-- that authentication exists. Do not grant until this access is wanted locally.
-- No profile editing, session/token tables, password changes or account resets.
SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- Full login/account read set is explicit so the intended contract is visible.
-- Additional exposure compared with current features: full_name/password_hash/created_at.
-- Future code must never use SELECT *, return hashes, or insert explicit user IDs.
GRANT SELECT (`user_id`, `full_name`, `email`, `password_hash`, `role`, `created_at`),
      INSERT (`full_name`, `email`, `password_hash`, `role`)
ON `driver_monitoring_dev`.`users` TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
