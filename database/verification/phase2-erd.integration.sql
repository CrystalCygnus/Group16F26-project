-- Rollback-only integration fixtures. Never COMMIT; all IDs are generated in-session.
SET SESSION time_zone = '+00:00';
START TRANSACTION;
SET @fixture = CONCAT('erd-', UUID(), '@example.invalid');
INSERT INTO users(full_name,email,password_hash,role) VALUES ('Fictional ERD Driver',@fixture,'!disabled-test-account','Driver');
SET @driver = LAST_INSERT_ID();
INSERT INTO vehicles(plate_number,make,model,year) VALUES ('ERD-FIXTURE','Fictional','Test',2026);
SET @vehicle = LAST_INSERT_ID();
INSERT INTO drivervehicles(driver_id,vehicle_id) VALUES (@driver,@vehicle);
SET @link = LAST_INSERT_ID();
INSERT INTO trips(link_id,start_time) VALUES (@link,'2026-11-11 12:00:00.123');
SET @trip = LAST_INSERT_ID();
SELECT 'PASS default status and precision' FROM trips WHERE trip_id=@trip AND status='InProgress' AND end_time IS NULL AND MICROSECOND(start_time)=123000;
-- EXPECT 1452: invalid association FK
INSERT INTO trips(link_id,start_time) VALUES (0,CURRENT_TIMESTAMP(3));
-- EXPECT 1644: direct completed INSERT bypass
INSERT INTO trips(link_id,start_time,end_time,status,expected_data_count) VALUES (@link,CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3),'Completed',1);
-- EXPECT 1644: empty completion
UPDATE trips SET end_time='2026-11-11 12:01:00',expected_data_count=1,status='Completed' WHERE trip_id=@trip;
INSERT INTO tripdata(trip_id,latitude,longitude,speed,acceleration,recorded_at) VALUES (@trip,43.1234567,-79.1234567,50.123,-0.123456,'2026-11-11 12:00:01.123');
-- EXPECT 1644: partial persistence (1 of 2)
UPDATE trips SET end_time='2026-11-11 12:01:00',expected_data_count=2,status='Completed' WHERE trip_id=@trip;
-- EXPECT 3819: coordinate constraint
INSERT INTO tripdata(trip_id,latitude,longitude,recorded_at) VALUES (@trip,91,0,CURRENT_TIMESTAMP(3));
-- EXPECT 3819: negative speed
INSERT INTO tripdata(trip_id,latitude,longitude,speed,recorded_at) VALUES (@trip,0,0,-1,CURRENT_TIMESTAMP(3));
SAVEPOINT before_finish;
UPDATE trips SET end_time='2026-11-11 12:01:00',expected_data_count=1,status='Completed' WHERE trip_id=@trip;
SELECT 'PASS completion after persisted data' FROM trips WHERE trip_id=@trip AND status='Completed';
-- EXPECT 1644: completed samples cannot be deleted
DELETE FROM tripdata WHERE trip_id=@trip;
-- EXPECT 1644: completed samples cannot be changed
UPDATE tripdata SET latitude=0 WHERE trip_id=@trip;
-- EXPECT 1644: completed samples cannot be appended
INSERT INTO tripdata(trip_id,latitude,longitude,recorded_at) VALUES (@trip,0,0,CURRENT_TIMESTAMP(3));
-- EXPECT 1644: completed trip cannot reopen
UPDATE trips SET status='InProgress' WHERE trip_id=@trip;
INSERT INTO drivingscores(trip_id,score_value) VALUES (@trip,88.25);
SELECT 'PASS score event defaults' FROM drivingscores WHERE trip_id=@trip AND speeding_events=0 AND hard_acceleration_events=0 AND hard_braking_events=0;
-- EXPECT 1062: one score per trip
INSERT INTO drivingscores(trip_id,score_value) VALUES (@trip,90);
-- EXPECT 3819: score bounds
UPDATE drivingscores SET score_value=101 WHERE trip_id=@trip;
-- EXPECT 1452: score FK
INSERT INTO drivingscores(trip_id,score_value) VALUES (0,90);
INSERT INTO consentrecords(driver_id,consent_type,consent_given) VALUES (@driver,'Location',0),(@driver,'Location',1);
SELECT 'PASS consent history' WHERE (SELECT COUNT(*) FROM consentrecords WHERE driver_id=@driver)=2;
-- EXPECT 3819: explicit Boolean
INSERT INTO consentrecords(driver_id,consent_type,consent_given) VALUES (@driver,'Location',2);
-- EXPECT 1452: consent Driver FK
INSERT INTO consentrecords(driver_id,consent_type,consent_given) VALUES (0,'Location',1);
-- EXPECT 1451: historical vehicle association protected
DELETE FROM drivervehicles WHERE link_id=@link;
ROLLBACK TO SAVEPOINT before_finish;
SELECT 'PASS rollback restores pending lifecycle' FROM trips WHERE trip_id=@trip AND status='InProgress' AND end_time IS NULL AND expected_data_count IS NULL;
SELECT 'PASS rollback restores score absence' WHERE NOT EXISTS (SELECT 1 FROM drivingscores WHERE trip_id=@trip);
SELECT 'PASS UTC session' WHERE @@session.time_zone='+00:00';
ROLLBACK;
SELECT 'PASS fixture rollback' WHERE NOT EXISTS(SELECT 1 FROM users WHERE email=@fixture);
