-- Run manually as an administrator in local Workbench ONLY after review.
-- Does not change tables/data. Do not run as the application account.
-- Run CREATE USER separately: its result displays a generated password locally.
-- Copy that password only into backend/.env; never into source code or chat.
-- If this account already exists, STOP and inspect SHOW GRANTS; do not overwrite it.
CREATE USER 'vehicle_link_app'@'localhost' IDENTIFIED BY RANDOM PASSWORD;

GRANT SELECT (user_id, role), UPDATE (user_id)
    ON driver_monitoring_dev.users TO 'vehicle_link_app'@'localhost';
GRANT SELECT (vehicle_id)
    ON driver_monitoring_dev.vehicles TO 'vehicle_link_app'@'localhost';
GRANT SELECT (link_id, driver_id, vehicle_id, unlinked_at), INSERT (driver_id, vehicle_id)
    ON driver_monitoring_dev.drivervehicles TO 'vehicle_link_app'@'localhost';

-- UPDATE(user_id) is needed for SELECT ... FOR UPDATE on users in MySQL 8.4.
-- API code does not update users. No password_hash, DELETE, DDL or GRANT privileges.
SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
