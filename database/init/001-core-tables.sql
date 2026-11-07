-- AB#63 / MySQL 8.4 / FRESH INSTALL ONLY.
-- Canonical core definitions, extracted from the former database/schema.sql.
-- Manually confirm driver_monitoring_dev does not exist before running.
-- Plain CREATE intentionally reports existing objects instead of hiding drift.
-- Workbench: stop execution on the first error; never continue after a failure.
-- Existing populated databases must follow database/migrations/UPGRADE.md.
-- No account creation, permissions, seed data or automatic execution.

CREATE DATABASE `driver_monitoring_dev`
    CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

USE `driver_monitoring_dev`;

CREATE TABLE `users` (
    `user_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `full_name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`),
    UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB;

CREATE TABLE `vehicles` (
    `vehicle_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `plate_number` VARCHAR(20) NOT NULL,
    `make` VARCHAR(50) NOT NULL,
    `model` VARCHAR(50) NOT NULL,
    `year` SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (`vehicle_id`)
) ENGINE=InnoDB;

CREATE TABLE `drivervehicles` (
    `link_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `driver_id` INT UNSIGNED NOT NULL,
    `vehicle_id` INT UNSIGNED NOT NULL,
    `linked_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `unlinked_at` DATETIME NULL DEFAULT NULL,
    PRIMARY KEY (`link_id`),
    KEY `idx_drivervehicles_driver_vehicle` (`driver_id`, `vehicle_id`),
    KEY `idx_drivervehicles_vehicle` (`vehicle_id`),
    CONSTRAINT `fk_drivervehicles_driver`
        FOREIGN KEY (`driver_id`) REFERENCES `users` (`user_id`)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_drivervehicles_vehicle`
        FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`vehicle_id`)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_drivervehicles_dates`
        CHECK (`unlinked_at` IS NULL OR `unlinked_at` >= `linked_at`)
) ENGINE=InnoDB;

-- No active-pair uniqueness constraint is added in AB#63.
-- Writers must retain the current Driver-first transaction locking convention.
-- Do not add UNIQUE(driver_id, vehicle_id): it would prevent historical re-linking.
-- Roles remain free text; the backend expects exactly Driver and Parent.
-- Plate numbers remain non-unique without an agreed jurisdiction model.

SHOW CREATE TABLE `users`;
SHOW CREATE TABLE `vehicles`;
SHOW CREATE TABLE `drivervehicles`;
