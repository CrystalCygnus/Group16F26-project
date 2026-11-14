-- V001: Phase 2 ERD entities supplied in the implementation request.
-- Existing five tables are prerequisites; never recreate them.
-- Run via database/docker/migrate.cjs --apply on existing Docker volumes.
USE `driver_monitoring_dev`;
SET SESSION time_zone = '+00:00';

CREATE TABLE `trips` (
    `trip_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `link_id` INT UNSIGNED NOT NULL,
    `start_time` DATETIME(3) NOT NULL,
    `end_time` DATETIME(3) NULL DEFAULT NULL,
    `status` ENUM('InProgress', 'Completed', 'Cancelled') NOT NULL DEFAULT 'InProgress',
    `expected_data_count` INT UNSIGNED NULL DEFAULT NULL,
    PRIMARY KEY (`trip_id`),
    KEY `idx_trips_link_start` (`link_id`, `start_time`, `trip_id`),
    CONSTRAINT `fk_trips_link` FOREIGN KEY (`link_id`) REFERENCES `drivervehicles` (`link_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_trips_times` CHECK (`end_time` IS NULL OR `end_time` >= `start_time`),
    CONSTRAINT `chk_trips_completion` CHECK (`status` <> 'Completed' OR (`end_time` IS NOT NULL AND `expected_data_count` IS NOT NULL AND `expected_data_count` > 0))
) ENGINE=InnoDB;

CREATE TABLE `tripdata` (
    `data_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `trip_id` INT UNSIGNED NOT NULL,
    `latitude` DECIMAL(10,7) NOT NULL,
    `longitude` DECIMAL(10,7) NOT NULL,
    `speed` DECIMAL(10,3) NULL DEFAULT NULL,
    `acceleration` DECIMAL(10,6) NULL DEFAULT NULL,
    `recorded_at` DATETIME(3) NOT NULL,
    PRIMARY KEY (`data_id`),
    KEY `idx_tripdata_trip_time` (`trip_id`, `recorded_at`, `data_id`),
    CONSTRAINT `fk_tripdata_trip` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`trip_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_tripdata_latitude` CHECK (`latitude` BETWEEN -90 AND 90),
    CONSTRAINT `chk_tripdata_longitude` CHECK (`longitude` BETWEEN -180 AND 180),
    CONSTRAINT `chk_tripdata_speed` CHECK (`speed` IS NULL OR `speed` >= 0)
) ENGINE=InnoDB;

CREATE TABLE `drivingscores` (
    `score_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `trip_id` INT UNSIGNED NOT NULL,
    `score_value` DECIMAL(5,2) NOT NULL,
    `speeding_events` INT UNSIGNED NOT NULL DEFAULT 0,
    `hard_acceleration_events` INT UNSIGNED NOT NULL DEFAULT 0,
    `hard_braking_events` INT UNSIGNED NOT NULL DEFAULT 0,
    `calculated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`score_id`),
    UNIQUE KEY `uq_drivingscores_trip` (`trip_id`),
    CONSTRAINT `fk_drivingscores_trip` FOREIGN KEY (`trip_id`) REFERENCES `trips` (`trip_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_drivingscores_value` CHECK (`score_value` BETWEEN 0 AND 100)
) ENGINE=InnoDB;

CREATE TABLE `consentrecords` (
    `consent_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `driver_id` INT UNSIGNED NOT NULL,
    `consent_type` VARCHAR(64) NOT NULL,
    `consent_given` TINYINT UNSIGNED NOT NULL,
    `recorded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`consent_id`),
    KEY `idx_consentrecords_driver_type_time` (`driver_id`, `consent_type`, `recorded_at`, `consent_id`),
    CONSTRAINT `fk_consentrecords_driver` FOREIGN KEY (`driver_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT `chk_consentrecords_given` CHECK (`consent_given` IN (0, 1)),
    CONSTRAINT `chk_consentrecords_type` CHECK (CHAR_LENGTH(TRIM(`consent_type`)) > 0)
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER `trips_before_insert` BEFORE INSERT ON `trips` FOR EACH ROW
BEGIN
    IF NEW.status = 'Completed' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Persist tripdata before completing a Trip.';
    END IF;
END$$
CREATE TRIGGER `trips_before_update` BEFORE UPDATE ON `trips` FOR EACH ROW
BEGIN
    DECLARE saved_count BIGINT UNSIGNED;
    IF OLD.status = 'Completed' AND (NOT (NEW.status <=> OLD.status)
        OR NOT (NEW.link_id <=> OLD.link_id) OR NOT (NEW.start_time <=> OLD.start_time)
        OR NOT (NEW.end_time <=> OLD.end_time) OR NOT (NEW.expected_data_count <=> OLD.expected_data_count)
        OR NEW.trip_id <> OLD.trip_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Completed Trip is immutable.';
    END IF;
    IF NEW.status = 'Completed' AND OLD.status <> 'Completed' THEN
        IF OLD.status <> 'InProgress' OR NEW.end_time IS NULL
            OR NEW.expected_data_count IS NULL OR NEW.expected_data_count = 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Completion requires end time and expected data count.';
        END IF;
        -- Current locking read, not a stale REPEATABLE READ snapshot.
        SELECT COUNT(*) INTO saved_count FROM tripdata WHERE trip_id = OLD.trip_id FOR UPDATE;
        IF saved_count <> NEW.expected_data_count THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Trip data persistence is incomplete.';
        END IF;
    END IF;
END$$
CREATE TRIGGER `tripdata_before_insert` BEFORE INSERT ON `tripdata` FOR EACH ROW
BEGIN
    DECLARE trip_status VARCHAR(16);
    SELECT status INTO trip_status FROM trips WHERE trip_id = NEW.trip_id FOR UPDATE;
    IF trip_status IS NULL OR trip_status <> 'InProgress' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Trip must exist and be InProgress for data writes.';
    END IF;
END$$
CREATE TRIGGER `tripdata_before_update` BEFORE UPDATE ON `tripdata` FOR EACH ROW
BEGIN
    DECLARE trip_status VARCHAR(16);
    IF NEW.trip_id <> OLD.trip_id THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Trip data cannot change ownership.';
    END IF;
    SELECT status INTO trip_status FROM trips WHERE trip_id = OLD.trip_id FOR UPDATE;
    IF trip_status <> 'InProgress' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Finalized Trip data is immutable.';
    END IF;
END$$
CREATE TRIGGER `tripdata_before_delete` BEFORE DELETE ON `tripdata` FOR EACH ROW
BEGIN
    DECLARE trip_status VARCHAR(16);
    SELECT status INTO trip_status FROM trips WHERE trip_id = OLD.trip_id FOR UPDATE;
    IF trip_status <> 'InProgress' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Finalized Trip data is immutable.';
    END IF;
END$$
DELIMITER ;
