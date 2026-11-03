-- LOCAL TEST DATA ONLY. Run schema.sql first and review its SHOW CREATE results.
-- Do not run against a shared/production database.
-- Existing matching rows are left unchanged; this script does not repair them.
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

-- Sequential reruns skip this fictional plate rather than adding another row.
-- This is a seed convenience, not a general uniqueness rule for plate numbers.
INSERT INTO `vehicles` (`plate_number`, `make`, `model`, `year`)
SELECT 'DEMO-0028', 'Toyota', 'Corolla', 2022
WHERE NOT EXISTS (
    SELECT 1 FROM `vehicles` WHERE `plate_number` = 'DEMO-0028'
);

COMMIT;

-- Verification: on a fresh database, expect one row from each SELECT.
-- IDs are assigned by MySQL; do not assume that either ID equals 1.
SELECT `user_id`, `full_name`, `email`, `role`, `created_at`
FROM `users` WHERE `email` = 'alex.driver@example.test';

SELECT `vehicle_id`, `plate_number`, `make`, `model`, `year`
FROM `vehicles` WHERE `plate_number` = 'DEMO-0028';

-- No drivervehicles row is inserted: later use the returned IDs to test the API.
