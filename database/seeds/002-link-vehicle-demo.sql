-- Optional local development vehicles for the Link Vehicle picker.
-- Run manually as a database administrator against your local test database.
-- Run sequentially: plate_number has no unique index.
-- Existing matching vehicles are preserved; no accounts or links are created.
USE `driver_monitoring_dev`;

INSERT INTO `vehicles` (`plate_number`, `make`, `model`, `year`)
SELECT demo.plate_number, demo.make, demo.model, demo.year
FROM (
    SELECT 'TEST-1001' AS plate_number, 'Toyota' AS make,
           'Corolla' AS model, 2022 AS year
    UNION ALL
    SELECT 'TEST-1002', 'Honda', 'Civic', 2023
    UNION ALL
    SELECT 'TEST-1003', 'Mazda', 'Mazda3', 2024
) AS demo
WHERE NOT EXISTS (
    SELECT 1 FROM `vehicles` AS existing
    WHERE existing.plate_number = demo.plate_number
);

SELECT `vehicle_id`, `plate_number`, `make`, `model`, `year`
FROM `vehicles`
WHERE `plate_number` IN ('TEST-1001', 'TEST-1002', 'TEST-1003')
ORDER BY `plate_number`;
