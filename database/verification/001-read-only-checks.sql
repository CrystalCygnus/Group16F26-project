-- AB#65: MANUAL ONLY. Never executed by verification scripts.
-- Restricted application connection; same host/port as the backend.
SELECT VERSION(), USER(), CURRENT_USER(), DATABASE(), @@lower_case_table_names;
SHOW GRANTS FOR CURRENT_USER;
SELECT user_id, role, email FROM driver_monitoring_dev.users LIMIT 0;
SELECT vehicle_id FROM driver_monitoring_dev.vehicles LIMIT 0;
SELECT link_id, driver_id, vehicle_id, unlinked_at
FROM driver_monitoring_dev.drivervehicles LIMIT 0;
SELECT parent_driver_link_id, parent_id, driver_id
FROM driver_monitoring_dev.parentdriverlinks LIMIT 0;
SELECT invitation_id, driver_id, parent_email, status, sent_at
FROM driver_monitoring_dev.parentinvitations LIMIT 0;

-- ADMINISTRATOR connection only, after inspecting exact table-name case:
-- Do not SELECT password hashes, invitation hashes or raw credentials.
SELECT TABLE_NAME, ENGINE, TABLE_COLLATION FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'driver_monitoring_dev' ORDER BY TABLE_NAME;
SHOW CREATE TABLE driver_monitoring_dev.users;
SHOW CREATE TABLE driver_monitoring_dev.vehicles;
SHOW CREATE TABLE driver_monitoring_dev.drivervehicles;
SHOW CREATE TABLE driver_monitoring_dev.parentdriverlinks;
SHOW CREATE TABLE driver_monitoring_dev.parentinvitations;
-- Phase 2 V001: administrator-only until corresponding APIs receive reviewed grants.
SHOW CREATE TABLE driver_monitoring_dev.trips;
SHOW CREATE TABLE driver_monitoring_dev.tripdata;
SHOW CREATE TABLE driver_monitoring_dev.drivingscores;
SHOW CREATE TABLE driver_monitoring_dev.consentrecords;
SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
SELECT user_id, full_name, email, role FROM driver_monitoring_dev.users
WHERE email IN ('alex.driver@example.test', 'pat.parent@example.test');
SELECT vehicle_id, plate_number, make, model, year
FROM driver_monitoring_dev.vehicles WHERE plate_number = 'DEMO-0028';
SELECT link_id, driver_id, vehicle_id, linked_at, unlinked_at
FROM driver_monitoring_dev.drivervehicles ORDER BY link_id DESC LIMIT 20;
SELECT invitation_id, driver_id, parent_email, status, created_at,
       expires_at, sent_at, accepted_at
FROM driver_monitoring_dev.parentinvitations ORDER BY invitation_id DESC LIMIT 20;
SELECT driver_id, vehicle_id, COUNT(*) AS active_count
FROM driver_monitoring_dev.drivervehicles WHERE unlinked_at IS NULL
GROUP BY driver_id, vehicle_id HAVING COUNT(*) > 1;
