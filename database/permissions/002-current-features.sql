-- AB#64: canonical grants for all currently implemented backend queries.
-- ADMINISTRATOR ONLY. All five AB#63 tables and the account must already exist.
-- Check exact table names/case and SHOW CREATE TABLE first on existing databases.
-- Additive and repeatable: no account creation, password reset or privilege revoke.
-- On errors/disconnects stop, reconnect, inspect SHOW GRANTS before retrying.
-- trips.js (UC-11 View Trip History, AB#52): read the Driver's completed trips,
-- their GPS points (for distance and speeds) and their scores. Read only.
-- Also used by Trip Details (GET /api/trips/:tripId).
GRANT SELECT (`trip_id`, `link_id`, `start_time`, `end_time`, `status`)
ON `driver_monitoring_dev`.`trips` TO 'vehicle_link_app'@'localhost';
GRANT SELECT (`data_id`, `trip_id`, `latitude`, `longitude`, `speed`, `acceleration`, `recorded_at`)
ON `driver_monitoring_dev`.`tripdata` TO 'vehicle_link_app'@'localhost';
GRANT SELECT (`trip_id`, `score_value`, `speeding_events`, `hard_acceleration_events`, `hard_braking_events`)
ON `driver_monitoring_dev`.`drivingscores` TO 'vehicle_link_app'@'localhost';
-- Score calculation on End Trip: write one score row per completed trip.
GRANT INSERT (`trip_id`, `score_value`, `speeding_events`, `hard_acceleration_events`, `hard_braking_events`)
ON `driver_monitoring_dev`.`drivingscores` TO 'vehicle_link_app'@'localhost';

-- trips.js (UC-3 End Trip, US-11): save the trip's samples, then mark it Completed
-- (or Cancelled when nothing was recorded). The NFR-4 triggers check the sample count.
GRANT INSERT (`trip_id`, `latitude`, `longitude`, `speed`, `acceleration`, `recorded_at`)
ON `driver_monitoring_dev`.`tripdata` TO 'vehicle_link_app'@'localhost';
GRANT UPDATE (`status`, `end_time`, `expected_data_count`)
ON `driver_monitoring_dev`.`trips` TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';

-- vehicle-links.js and parent-invitation-repository.js: driver locks and email lookup.
-- Retain UPDATE(user_id) for SELECT ... FOR UPDATE compatibility; API does not
-- modify user_id. Column grants cannot restrict this privilege to locking alone.
-- Registration uses defaults for user_id/created_at; no password SELECT needed.
GRANT SELECT (`user_id`, `role`, `email`),
      INSERT (`full_name`, `email`, `password_hash`, `role`), UPDATE (`user_id`)
ON `driver_monitoring_dev`.`users` TO 'vehicle_link_app'@'localhost';

-- Vehicle existence check / FOR SHARE and the Driver's vehicle picker.
GRANT SELECT (`vehicle_id`, `plate_number`, `make`, `model`, `year`)
ON `driver_monitoring_dev`.`vehicles` TO 'vehicle_link_app'@'localhost';

-- Link, ownership/active checks, unlink and verify-vehicle-link.js.
GRANT SELECT (`link_id`, `driver_id`, `vehicle_id`, `unlinked_at`),
      INSERT (`driver_id`, `vehicle_id`), UPDATE (`unlinked_at`)
ON `driver_monitoring_dev`.`drivervehicles` TO 'vehicle_link_app'@'localhost';

-- Invitation acceptance creates a unique Parent-Driver association.
GRANT SELECT (`parent_driver_link_id`, `parent_id`, `driver_id`),
      INSERT (`parent_id`, `driver_id`)
ON `driver_monitoring_dev`.`parentdriverlinks` TO 'vehicle_link_app'@'localhost';

-- SELECT includes WHERE columns, not just returned columns.
-- Includes Task #37 sent_at reads and digest/expiry rotation + delivery status.
-- Acceptance reads the digest/expiry and updates status atomically; no generated-column writes.
GRANT SELECT (`invitation_id`, `driver_id`, `parent_email`, `status`, `sent_at`,
              `token_hash`, `expires_at`, `accepted_at`),
      INSERT (`driver_id`, `parent_email`, `token_hash`, `status`,
              `consent_given_at`, `expires_at`),
      UPDATE (`token_hash`, `expires_at`, `sent_at`, `status`, `accepted_at`)
ON `driver_monitoring_dev`.`parentinvitations` TO 'vehicle_link_app'@'localhost';

-- consent.js (UC-12): save each Allow/Decline and read the latest decision.
-- recorded_at and consent_id use database defaults; no UPDATE or DELETE (history is kept).
GRANT SELECT (`consent_id`, `driver_id`, `consent_type`, `consent_given`, `recorded_at`),
      INSERT (`driver_id`, `consent_type`, `consent_given`)
ON `driver_monitoring_dev`.`consentrecords` TO 'vehicle_link_app'@'localhost';

-- trips.js (UC-2 Start Trip, AB#85): create an InProgress trip. trip_id uses AUTO_INCREMENT;
-- end_time and expected_data_count stay NULL until End Trip. No SELECT/UPDATE/DELETE yet.
GRANT INSERT (`link_id`, `start_time`, `status`)
ON `driver_monitoring_dev`.`trips` TO 'vehicle_link_app'@'localhost';

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
