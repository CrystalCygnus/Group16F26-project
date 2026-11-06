-- Azure Boards Task #36: additive MySQL 8.4 migration.
-- REVIEW AND RUN MANUALLY AS A DATABASE ADMINISTRATOR ONLY AFTER APPROVAL.
-- This file creates new tables only. It does not DROP, ALTER, DELETE, TRUNCATE,
-- recreate, or update any existing table or row.
--
-- Do not rerun blindly. The preflight query must return zero rows. If either
-- table already exists, stop and inspect SHOW CREATE TABLE instead.

USE `driver_monitoring_dev`;

SELECT `TABLE_NAME`
FROM `information_schema`.`TABLES`
WHERE `TABLE_SCHEMA` = DATABASE()
  AND LOWER(`TABLE_NAME`) IN ('parentinvitations', 'parentdriverlinks');

-- Logical ER entity: PARENT_DRIVER_LINK.
-- The two foreign keys deliberately use INT UNSIGNED, matching users.user_id.
CREATE TABLE `parentdriverlinks` (
    `parent_driver_link_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `parent_id` INT UNSIGNED NOT NULL,
    `driver_id` INT UNSIGNED NOT NULL,
    `linked_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`parent_driver_link_id`),
    UNIQUE KEY `uq_parentdriverlinks_parent_driver` (`parent_id`, `driver_id`),
    KEY `idx_parentdriverlinks_driver` (`driver_id`),
    CONSTRAINT `fk_parentdriverlinks_parent`
        FOREIGN KEY (`parent_id`) REFERENCES `users` (`user_id`),
    CONSTRAINT `fk_parentdriverlinks_driver`
        FOREIGN KEY (`driver_id`) REFERENCES `users` (`user_id`),
    CONSTRAINT `chk_parentdriverlinks_distinct_users`
        CHECK (`parent_id` <> `driver_id`)
) ENGINE=InnoDB;

-- Logical ER entity: PARENT_INVITATION.
-- token_hash stores a lowercase SHA-256 hex digest (64 ASCII characters).
-- No plaintext invitation token column exists.
--
-- pending_email is an internal generated column. It is populated only for a
-- Pending invitation. MySQL permits multiple NULL values in a UNIQUE index, so
-- the index prevents duplicate Pending invitations while preserving historical
-- Accepted, Expired, and Revoked invitations for the same Driver and email.
CREATE TABLE `parentinvitations` (
    `invitation_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `driver_id` INT UNSIGNED NOT NULL,
    `parent_email` VARCHAR(255) NOT NULL,
    `token_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `status` ENUM('Pending', 'Accepted', 'Expired', 'Revoked')
        NOT NULL DEFAULT 'Pending',
    `consent_given_at` TIMESTAMP NOT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `expires_at` TIMESTAMP NOT NULL,
    `sent_at` TIMESTAMP NULL DEFAULT NULL,
    `accepted_at` TIMESTAMP NULL DEFAULT NULL,
    `pending_email` VARCHAR(255)
        GENERATED ALWAYS AS (
            CASE WHEN `status` = 'Pending' THEN LOWER(`parent_email`) ELSE NULL END
        ) STORED,
    PRIMARY KEY (`invitation_id`),
    UNIQUE KEY `uq_parentinvitations_token_hash` (`token_hash`),
    UNIQUE KEY `uq_parentinvitations_pending_email`
        (`driver_id`, `pending_email`),
    KEY `idx_parentinvitations_driver_status` (`driver_id`, `status`),
    KEY `idx_parentinvitations_expiry` (`status`, `expires_at`),
    CONSTRAINT `fk_parentinvitations_driver`
        FOREIGN KEY (`driver_id`) REFERENCES `users` (`user_id`),
    CONSTRAINT `chk_parentinvitations_expiry`
        CHECK (`expires_at` > `created_at`),
    CONSTRAINT `chk_parentinvitations_acceptance`
        CHECK ((`status` = 'Accepted' AND `accepted_at` IS NOT NULL)
               OR `status` <> 'Accepted')
) ENGINE=InnoDB;

-- Verification only. Review the exact columns, generated expression, indexes,
-- foreign keys, checks, and InnoDB engine before granting application access.
SHOW CREATE TABLE `parentdriverlinks`;
SHOW CREATE TABLE `parentinvitations`;

SELECT `TABLE_NAME`, `ENGINE`
FROM `information_schema`.`TABLES`
WHERE `TABLE_SCHEMA` = DATABASE()
  AND LOWER(`TABLE_NAME`) IN ('parentinvitations', 'parentdriverlinks')
ORDER BY `TABLE_NAME`;
