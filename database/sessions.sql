-- Log in (session tokens): additive MySQL 8.4 migration.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER APPROVAL.
-- This file creates one new table. It does not DROP, ALTER, DELETE, TRUNCATE,
-- recreate, or update any existing table or row.
--
-- Do not rerun blindly. The preflight query must return zero rows. If the table
-- already exists, stop and inspect SHOW CREATE TABLE instead.

USE `driver_monitoring_dev`;

SELECT `TABLE_NAME`
FROM `information_schema`.`TABLES`
WHERE `TABLE_SCHEMA` = DATABASE()
  AND LOWER(`TABLE_NAME`) = 'sessions';

-- token_hash stores a lowercase SHA-256 hex digest (64 ASCII characters) of the
-- session token. No plaintext token column exists, so a database leak does not
-- expose usable tokens (same convention as parentinvitations.token_hash).
-- A session is valid while revoked_at IS NULL and expires_at is in the future.
CREATE TABLE `sessions` (
    `session_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` INT UNSIGNED NOT NULL,
    `token_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `expires_at` TIMESTAMP NOT NULL,
    `revoked_at` TIMESTAMP NULL DEFAULT NULL,
    PRIMARY KEY (`session_id`),
    UNIQUE KEY `uq_sessions_token_hash` (`token_hash`),
    KEY `idx_sessions_user` (`user_id`),
    CONSTRAINT `fk_sessions_user`
        FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`),
    CONSTRAINT `chk_sessions_expiry`
        CHECK (`expires_at` > `created_at`)
) ENGINE=InnoDB;

-- Verification only. Review the columns, unique key, foreign key, check and
-- InnoDB engine before granting application access.
SHOW CREATE TABLE `sessions`;

SELECT `TABLE_NAME`, `ENGINE`
FROM `information_schema`.`TABLES`
WHERE `TABLE_SCHEMA` = DATABASE()
  AND LOWER(`TABLE_NAME`) = 'sessions';
