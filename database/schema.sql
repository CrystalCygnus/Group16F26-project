-- MySQL 8.4. Run manually in MySQL Workbench after reviewing this file.
-- Additive setup only: no DROP, TRUNCATE, or ALTER statements.
-- IF NOT EXISTS preserves existing objects; it does NOT validate their structure.
-- Assumptions: listed business fields are required; role is free text for now.
-- Plate numbers are not assumed globally unique without a jurisdiction field.

CREATE DATABASE IF NOT EXISTS `driver_monitoring_dev`
    CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

USE `driver_monitoring_dev`;

CREATE TABLE IF NOT EXISTS `Users` (
    `user_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `full_name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`user_id`),
    UNIQUE KEY `uq_users_email` (`email`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `Vehicles` (
    `vehicle_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `plate_number` VARCHAR(20) NOT NULL,
    `make` VARCHAR(50) NOT NULL,
    `model` VARCHAR(50) NOT NULL,
    `year` SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (`vehicle_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `DriverVehicles` (
    `link_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `driver_id` INT UNSIGNED NOT NULL,
    `vehicle_id` INT UNSIGNED NOT NULL,
    `linked_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `unlinked_at` DATETIME NULL DEFAULT NULL,
    PRIMARY KEY (`link_id`),
    KEY `idx_drivervehicles_driver_vehicle` (`driver_id`, `vehicle_id`),
    KEY `idx_drivervehicles_vehicle` (`vehicle_id`),
    CONSTRAINT `fk_drivervehicles_driver`
        FOREIGN KEY (`driver_id`) REFERENCES `Users` (`user_id`)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `fk_drivervehicles_vehicle`
        FOREIGN KEY (`vehicle_id`) REFERENCES `Vehicles` (`vehicle_id`)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_drivervehicles_dates`
        CHECK (`unlinked_at` IS NULL OR `unlinked_at` >= `linked_at`)
) ENGINE=InnoDB;

-- This first schema does not yet enforce one active link per driver/vehicle pair.
-- A UNIQUE(driver_id, vehicle_id) would also block re-linking after unlinking.
-- Active-link uniqueness and checking role = 'Driver' need explicit design
-- when implementing the database-backed API; foreign keys only check existence.

-- Verification: expect these three table names, then inspect columns and keys.
SELECT DATABASE() AS `selected_database`;
SHOW TABLES;
SHOW CREATE TABLE `Users`;
SHOW CREATE TABLE `Vehicles`;
SHOW CREATE TABLE `DriverVehicles`;

-- Active links: use IS NULL, not = NULL.
SELECT `link_id`, `driver_id`, `vehicle_id`, `linked_at`
FROM `DriverVehicles`
WHERE `unlinked_at` IS NULL;
