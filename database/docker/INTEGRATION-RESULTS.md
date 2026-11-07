# Docker integration verification ? 2026-11-06

Branch: feature/docker-mysql. Existing Docker volume retained; native Windows
MySQL port 3306 was not accessed. No passwords, environment files or business logic
were modified. Docker remained healthy after verification.

## Target and method

An ephemeral HTTP listener used the existing Express app and real mysql2 pool on
the Windows host. DB_HOST/DB_PORT were explicitly overridden to 127.0.0.1:3307
before importing the backend. Pool construction asserted that target, then its
server UUID was compared to the container's UUID. CURRENT_USER was
vehicle_link_app@%, database driver_monitoring_dev. This verifies the test backend,
not any separately running backend process or its environment.

The canonical fictional seed was missing, so its minimal inserts were explained
before execution. Added Alex Demo Driver, Pat Demo Parent and DEMO-0028. No seed
links/invitations were created. Existing records and the named volume were kept.

## Results

| Check | Result |
| --- | --- |
| GET /api/health | 200 |
| POST /api/vehicle-links | 201; link_id=1, Driver=1, Vehicle=1; DB row verified active |
| Duplicate active link | 409 |
| DELETE /api/vehicle-links/1 | 200; same DB row retained, unlinked_at populated |
| Repeated DELETE | 409; unlink timestamp unchanged |
| Mailtrap configuration | Required settings present; SMTP host matched Sandbox |
| POST /api/parent-invitations | 201; SMTP sandbox-accepted |
| Invitation persistence | invitation_id=1, Pending, sent_at populated |
| Duplicate sent Pending invitation | 409 |
| Missing column privileges | None encountered in these paths |
| Existing automated suite | 60 passed, 0 failed, 0 skipped; guarded mock runner |
| Docker health after tests | healthy |

The Mailtrap web inbox was not inspected: SMTP acceptance is verified, not inbox
rendering, real-world recipient delivery or invitation acceptance. SMTP-failure
retry/token rotation is covered by mocks, not a deliberate live failure here.
Test rows remain for inspection; no cleanup DELETE was performed.

## Confirmed time-zone compatibility issue (unfixed)

Windows Node zone is America/Toronto; Docker MySQL SYSTEM zone is UTC. db.js does
not specify mysql2 timezone handling. The read-only raw DB inspection showed:

- drivervehicles linked_at/unlinked_at: 2026-11-06 23:45:02 (UTC server time).
  mysql2 interpreted DATETIME as Toronto local time and returned 04:45:02Z.
- Invitation created_at: 2026-11-06 23:45:02 (server default).
- consent_given_at: 2026-11-06 18:45:02.
- expires_at: 2026-11-07 18:45:02.
- sent_at: 2026-11-06 18:45:03.
- Actual DB created-to-expiry interval: 68400 seconds (19 hours), not 86400.

Application-generated Date values are serialized in the host local zone while
server-generated timestamps use UTC. Round-trip parsing can mask the discrepancy
in API responses. The feature/permission tests pass, but full temporal correctness
does not. Agree an explicit UTC client/session contract and rerun date/expiry
assertions before calling the integration fully accepted. Do not rewrite existing
records automatically; any historical correction needs separate review. This
verification made no application or data repair for that issue.

## Follow-up: UTC fix verified

The historical unfixed issue above was subsequently corrected in db.js and
utc-pool.js. See ../../backend/UTC.md for details. New invitation #2 has exactly
86400 seconds created-to-expiry and sent_at in UTC; existing #1 remains unchanged.
Live UTC/Toronto text and prepared-protocol Date checks, both DST transitions,
concurrent UTC sessions and vehicle link/unlink UTC readback passed. Automated
suite: 66 passed. No permissions/schema/password changes were needed.
