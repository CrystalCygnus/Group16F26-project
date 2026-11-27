-- AB#63: OPTIONAL LOCAL TEST DATA ONLY. Initialize all five tables first.
-- Do not run against a shared/production database.
-- Existing matching rows are left unchanged; this script does not repair them.
-- Run sequentially, never concurrently: vehicle plates have no unique index.
-- In Workbench execute transaction statements individually and STOP on errors.
-- On any INSERT error, issue ROLLBACK manually; do not continue to COMMIT.
-- Two accounts below are deliberately unusable for login; no passwords are stored.
USE `driver_monitoring_dev`;

START TRANSACTION;

-- Intentionally unusable placeholder, NOT a real password or a password hash.
-- This fictional account is for vehicle-link tests, not login tests.
-- Future registration/login must use an application-generated secure hash.
INSERT INTO `users` (`full_name`, `email`, `password_hash`, `role`)
SELECT 'Alex Demo Driver', 'alex.driver@example.test',
       'DISABLED_LOCAL_TEST_ACCOUNT', 'Driver'
WHERE NOT EXISTS (
    SELECT 1 FROM `users` WHERE `email` = 'alex.driver@example.test'
);

INSERT INTO `users` (`full_name`, `email`, `password_hash`, `role`)
SELECT 'Pat Demo Parent', 'pat.parent@example.test',
       'DISABLED_LOCAL_TEST_ACCOUNT', 'Parent'
WHERE NOT EXISTS (
    SELECT 1 FROM `users` WHERE `email` = 'pat.parent@example.test'
);

-- Sequential reruns skip this fictional plate rather than adding another row.
-- This is a seed convenience, not a general uniqueness rule for plate numbers.
INSERT INTO `vehicles` (`plate_number`, `make`, `model`, `year`)
SELECT 'DEMO-0028', 'Toyota', 'Corolla', 2022
WHERE NOT EXISTS (
    SELECT 1 FROM `vehicles` WHERE `plate_number` = 'DEMO-0028'
);

COMMIT;

-- Verification: expect two fictional accounts and one vehicle on a fresh seed.
-- IDs are assigned by MySQL; do not assume that either ID equals 1.
SELECT `user_id`, `full_name`, `email`, `role`, `created_at`
FROM `users` WHERE `email` IN ('alex.driver@example.test', 'pat.parent@example.test');

SELECT `vehicle_id`, `plate_number`, `make`, `model`, `year`
FROM `vehicles` WHERE `plate_number` = 'DEMO-0028';

-- No links, invitations or tokens are inserted. Use returned IDs to test APIs.
-- A skipped existing account may differ: review role/name results, never overwrite.
-- .test addresses are fictional; SMTP sandbox delivery is a separate manual test.
