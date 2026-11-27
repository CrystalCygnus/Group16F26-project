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

## Invitation acceptance: Docker permission and transaction verification â€” 2026-11-11

The existing Docker instance was updated through its container-local administrator
socket using the existing mounted secret. No credentials were printed or changed.
Application connections were forced to 127.0.0.1:3307 and their server UUID matched
that of the named container. The native Windows MySQL server was not accessed.

The actual account is `vehicle_link_app@%`. Only these missing column privileges
were added (all prior grants retained):

```sql
GRANT SELECT (token_hash, expires_at, accepted_at), UPDATE (status, accepted_at)
ON driver_monitoring_dev.parentinvitations TO 'vehicle_link_app'@'%';
GRANT INSERT (parent_id, driver_id)
ON driver_monitoring_dev.parentdriverlinks TO 'vehicle_link_app'@'%';
```

No table-wide privilege, DELETE, GRANT OPTION or account/password change was added.
Existing SELECT privileges already covered invitation IDs, Driver IDs, recipient
email, status and association IDs. Parent/Driver account reads and locks also
already had the necessary grants. Password-hash SELECT remains denied.

Executed `node backend/verify-parent-invitation-acceptance.js` with these results:

- Real restricted-pool queries successfully read the required columns.
- Two concurrent repository acceptances produced one success and one 409.
- Exactly one association and an Accepted invitation with accepted_at were committed.
- Reacceptance, a second invitation for an existing pair, and a direct duplicate
  insert were rejected; the database unique constraint was exercised.
- A test-only connection wrapper substituted equal IDs for the association INSERT,
  causing a real MySQL CHECK constraint failure after the real acceptance UPDATE.
  The repository rolled back: Pending status, NULL accepted_at, no association.
  Retrying through the unmodified repository succeeded.
- An expired Pending invitation returned 410 using the database clock.
- UTC session +00:00 and the 86400-second invitation lifetime were verified.
- Fictional fixtures were removed in finally; before/after snapshots of all existing
  users, invitations and parent-driver links matched. Auto-increment counters were
  allowed to advance, never reset. No existing real records were modified.
- Complete backend suite: 91 passed, 0 failed. Database static verification passed;
  Docker init-hook shell syntax and git diff whitespace checks passed.

Fresh-install path verified by inspection: compose.yaml mounts the updated canonical
permissions file at /opt/driver-safety/current-features.sql. The existing
003-configure-app.sh initial-install hook reads it and translates localhost to %
for the Docker account. The running container sees the updated file. Thus new empty
Docker installations receive these grants automatically. No new-volume installation
was executed, and no volume was reset/deleted. Existing volumes do not rerun init
hooks; this instance received only the explicit additive grants above.

Authentication remains the only application-flow blocker: production HTTP acceptance
still fails closed with 401. Real authenticated success, wrong authenticated Parent,
session/token expiry and the email-to-authenticated-acceptance end-to-end flow await
working authentication. Repository integration does not certify those HTTP flows;
no production bypass, temporary public route or SMTP send was introduced.

## Registration permission fix verified ¡ª 2026-11-11

Application connection forced to 127.0.0.1:3307, driver_monitoring_dev; server UUID
matched container-local administrator and CURRENT_USER was vehicle_link_app@%.
Applied only INSERT(full_name,email,password_hash,role) on users to that account.
Canonical current-feature grants now supply registration on fresh Docker installs;
registration-permissions.sql is a compatibility notice, avoiding divergent grants.

Real existing Express /api/register was served temporarily on host loopback only,
using the normal app pool and unchanged API. Random reserved-domain fictional
Driver and Parent emails each returned 201; trimmed/lowercase email and canonical
roles were verified. Admin-only readback confirmed scrypt hashes verify the generated
test password; neither plaintext nor hashes appeared in responses/logs. Duplicate
emails returned 409. Invalid Admin role returned 400 and inserted no row. App
password_hash SELECT remained denied; no broad grants, DELETE or GRANT OPTION added.

Finally removed only the two exact random fixture emails and verified the data
snapshot of all five tables matched the original. Auto-increment counters advanced
normally and were not reset. No existing accounts, invitations or relationships
were modified. No passwords/.env/volumes changed. Future tables remain uncreated.
This verifies registration, not Login or authenticated invitation acceptance.

Post-change validation: complete backend suite 91 passed, 0 failed; static grant
coverage now includes registration.js (23 SQL statements checked), and passes.
Docker init-hook shell syntax and git diff whitespace checks pass. The running
container sees the updated canonical grants through its existing bind mount.
Fresh Windows/macOS automatic grant flow was inspected, not tested by creating
new volumes or running on a macOS host.

## Phase 2 ERD V001 ¡ª 2026-11-11

Visually checked the supplied Phase 2 report page 19 and read page 5 NFR-4.
Applied migrations/001-phase2-erd.sql to the UUID-verified Docker database through
its container-local administrator. Host connection was restricted to 127.0.0.1:3307.
The migration adds four ERD tables and five NFR-4 triggers; no existing table ALTER,
record rewrite, password change or application grant is included. The initial
postflight needed normalization of MySQL CHECK-expression quote escaping; after
fixing the verifier, every new definition matched and repeat --apply was a no-op.

Verified nine lowercase InnoDB tables, original relationship FKs, new columns/types,
nullability/defaults, PKs, indexes, RESTRICT FKs, unique score per Trip, CHECKs and
trigger bodies. Rollback-only SQL tests passed eight positive checks and sixteen
expected constraint failures: missing FK targets, direct/empty/partial completion,
coordinate/speed/score/Boolean ranges, duplicate scores, completed-data mutation,
historical-link deletion protection and rollback restoration. UTC and millisecond
precision passed. All nine tables' row-data snapshots matched before/after; no
fixture remained. Auto-increment sequences may advance and were not reset.

Existing backend regression: 91 passed, 0 failed. Static schema/grant verification
covers nine tables and 23 existing SQL statements. Compose configuration validation,
init-hook bash syntax and diff whitespace checks passed. No future Trip/GPS/Score/
Consent app grants added. Fresh-install mounting/order was inspected and validated,
not exercised by creating/deleting a volume; no macOS host was available for runtime
validation. Run the same scripts on macOS Docker Desktop for local acceptance.

NFR-4 database safeguards are implemented, but end-to-end reliability still requires
the future Trip API to verify the upload manifest, handle retries, commit atomically
and report saved only after COMMIT. Existing frontend in-memory completion has not
been rewritten. Report differences and unsettled contracts are in future-schema.md.
