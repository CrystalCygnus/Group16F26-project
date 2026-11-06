-- AB#64: ADMINISTRATOR ONLY, fresh local account only, MySQL 8.0.46 / 8.4.
-- Review permissions/README.md before execution. Never run as a batch with grants.
-- First run the SELECT below by itself. If it returns a row, STOP and skip CREATE.
SELECT User, Host FROM mysql.user
WHERE User = 'vehicle_link_app' AND Host = 'localhost';

-- ONLY if the preceding SELECT returned zero rows, execute this statement alone.
-- MySQL generates a local password and returns it in the result grid.
-- Save it only in your local credential store/ignored backend/.env, never in Git,
-- screenshots, logs or chat. Do not export the result grid.
-- No IF NOT EXISTS: an existing account must produce an error, not be reset.
CREATE USER 'vehicle_link_app'@'localhost' IDENTIFIED BY RANDOM PASSWORD;

SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
