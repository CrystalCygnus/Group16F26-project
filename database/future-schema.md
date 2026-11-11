# Phase 2 schema and remaining API contracts

## Design source and current implementation

Primary reference: Group-16-Phase-2-Report-Chengcheng-Takk-JeanPaul-TsaiNing (1).pdf,
page 19 ERD, visually inspected; page 5 NFR-4; pages 7 and 9 UC-2/UC-3. The original
report is not copied into Git. V001 in migrations/001-phase2-erd.sql implements
`trips`, `tripdata`, `drivingscores`, `consentrecords`. The earlier candidate names
trip_location_samples/trip_scores are superseded; do not create parallel tables.
The five existing tables are unchanged. Exact types/indexes/checks are in V001.

Relationships: drivervehicles 1:N trips; trips 1:N tripdata; trips 1:0..1
 drivingscores (UNIQUE trip_id); users 1:N consentrecords. All use RESTRICT FKs.
All new IDs/FKs are INT UNSIGNED, matching the existing Node/MySQL convention.
All timestamps are DATETIME(3), interpreted as UTC via the existing pool/session
contract. Sample capture timestamps and start/end time come from explicit payloads;
score/consent recorded timestamps default to database CURRENT_TIMESTAMP(3).

## Explicit ERD differences

- Physical table names are lowercase for Linux Docker on Windows/macOS.
- `trips.expected_data_count` is an additional nullable unsigned integer used by
  NFR-4 guards. Five triggers block completion before the declared sample count is
  stored and keep Completed trips/data immutable. Existing tables have no triggers
  added or altered. Zero-sample trips cannot complete under this initial contract.
- ERD specifies no SQL types, units, nullability, score range, CHECKs or indexes.
  V001 uses coordinate DECIMAL(10,7), nullable speed DECIMAL(10,3), nullable signed
  acceleration DECIMAL(10,6), score DECIMAL(5,2) bounded 0..100, unsigned event
  counters default 0, and explicit consent Boolean with no default acceptance.
- Status API strings are InProgress/Completed/Cancelled; the report's UI text
  "In progress" maps to InProgress. UI wording need not change.
- The original ERD's ParentDriverLinks.invitation_id is absent in the existing
  production schema. This task intentionally does not add/backfill it or rewrite
  working invitation relationships. Existing token_hash replaces the conceptual
  invitation_token securely; plaintext tokens must never be stored.

## NFR-4 integration contract

Begin a transaction, lock the authenticated Driver then its association/trip in
consistent order, persist/validate the complete payload, then UPDATE trips with
end_time, expected_data_count and status='Completed', and COMMIT. Send success to
the device ONLY after commit. Roll back the whole operation on failure; do not show
"saved" on HTTP/database failure. This task adds database guards, not a Trip API.
The current UI's in-memory Completed state is not a durable server confirmation.

Completion trigger checks a current locking COUNT, not an old REPEATABLE READ
snapshot. Sample write triggers lock the parent Trip, serializing against completion.
Direct Completed INSERT, missing/zero/wrong count and Completed-data changes fail.
If samples and completion share a transaction, commit/rollback is atomic. Completed
trips may be read but not reopened/edited. A cancelled trip accepts no new samples.
Future writers must lock the parent Trip BEFORE manipulating samples to reduce
row-lock inversion; deadlock/timeout means rollback and bounded idempotent retry.

The database cannot discover missing device data or detect a dishonest declared
count. The API must validate an authoritative upload manifest and duplicate retries.
Count equality alone does not detect two duplicates replacing a missing sample.
No sequence/client UUID/checksum column is silently invented in the ERD schema:
team agreement and a subsequent additive migration are required for reliable batch
idempotency. No app writes to these four tables are granted until those APIs ship.

## Decisions still requiring Trip/GPS/Score/Consent owners

- Authenticate Driver; verify active vehicle link at start, Parent access policy,
  concurrent active-trip rules and behavior when unlink occurs mid-trip.
- Offline start/end, stable client Trip IDs, retry/batch keys, upload manifest and
  data-count derivation. Decide zero-sample handling before exposing completion.
- GPS frequency and units: current branch's routed screen rounds values/uses 20s;
  latest audited main has full-precision 1s samples. Upload full precision and UTC
  instants, not UI strings. Proposed speed unit is km/h, matching current code.
- Acceleration must distinguish signed longitudinal acceleration from the current
  frontend magnitude including gravity. Decide g versus m/s^2, axes, filtering and
  hard-braking derivation; the signed SQL field does not choose an algorithm.
- Confirm 0..100 scoring, thresholds, event counts, worker identity and recalculation.
  ERD permits one score per Trip, not algorithm-version history. Scores should only
  be generated from Completed immutable data; enforce this in the scoring API.
- Consent type vocabulary/version, Driver role enforcement, withdrawal interpretation,
  device-specific permission versus business consent, retention and access. Keep
  consent history (new rows); do not default consent_given to true. FK verifies user
  existence, not role. There is no consent endpoint implemented by this task.
- Growth beyond INT UNSIGNED requires a reviewed capacity/BIGINT serialization plan.

## Permissions and upgrade policy

Existing current-feature grants cover registration, vehicles and invitations.
No new SELECT/INSERT/UPDATE/DELETE grants are needed for current implemented APIs;
all four new tables remain inaccessible to the application account for now.
When APIs ship, add explicit column grants for actual predicates/reads/inserts;
score INSERT/UPDATE should be limited to the chosen server/worker identity. Never
use broad database grants, expose hash reads for telemetry, or enable public writes.

V001 runner is database/docker/migrate.cjs. It verifies Docker host-port UUID,
baseline FK types and object absence; --apply creates only missing V001 objects.
An exact complete schema is verified and skipped on repeat. A partial or drifted
schema stops for review, never drops/recreates objects. No tenth migration-ledger
table is added; version is identified by the immutable V001 file and structural
verification. Before future V002, extend ordered version handling and decide whether
to add a ledger/checksum record explicitly. MySQL DDL implicitly commits; partial
failure requires an inspected forward repair, not transactional rollback of DDL.
Existing volumes must run the upgrade explicitly; init hooks only run on empty
volumes. Never delete volumes or replay the five-table baseline on populated data.
