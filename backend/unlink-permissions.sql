-- UC-10: run this ONE grant as an administrator on the existing local database.
-- The existing application account already has the required SELECT permissions.
-- Do not rerun CREATE USER, schema.sql or seed.sql for this feature.
-- No record, table, database or password is created or deleted here.
GRANT UPDATE (unlinked_at)
    ON driver_monitoring_dev.drivervehicles TO 'vehicle_link_app'@'localhost';
