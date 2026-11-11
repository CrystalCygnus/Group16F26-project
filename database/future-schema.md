# Future Sprint 2 and Sprint 3 schema proposals

Design notes only: none of these tables, columns or permissions are created by
AB#63. Confirm acceptance criteria, retention and authorization before migrations.
Keep the five existing business tables and their records as the starting point.

| Area | Candidate structure | Decisions and integrity requirements |
| --- | --- | --- |
| Trip recording | `trips` | Stable server ID, client-generated trip ID, `drivervehicles.link_id` FK, start/end times, lifecycle status. End cannot precede start. Retain historical association when a vehicle is unlinked. If also storing driver ID, enforce consistency with the referenced association. Decide policy for a trip already running when unlink occurs. |
| GPS and route maps | `trip_location_samples` | Trip FK, sequence, device capture time, server receipt time, latitude/longitude, accuracy and optional speed. Define ranges, units, precision and `(trip_id, sequence)` uniqueness. Index by trip and sample order. Route maps derive from samples; no separate route table is required by default. |
| Acceleration | `trip_acceleration_samples` | Trip FK, sequence, capture time, x/y/z, units, coordinate frame and sampling frequency. Define whether raw or gravity-adjusted values are stored. Consider a shared telemetry model only after agreeing sampling and upload contracts. |
| Location consent | `consent_records` | User FK, scope, consent-text version, granted/withdrawn times. OS permission status is device-specific and is not proof of business consent; capture separately if needed. Existing invitation consent is not location consent. |
| Reliable uploads | Unique client trip key; optionally `trip_upload_batches` | Scope client IDs by owner/device, use idempotency keys and per-trip batch/sample uniqueness. Record checksum, expected counts, received/finalized status and timestamps as needed. Reject conflicting retries; atomic completion must prevent scoring partial data. Client durable queue/retry is also necessary. |
| Driving scores | `trip_scores`; optionally `driving_events` | Trip FK, algorithm version, calculation time, bounded total/component scores. Decide score history/recalculation uniqueness and event thresholds. Avoid scoring incomplete uploads. |
| Parent access | Existing `parentdriverlinks` plus trip/score queries | Validate authenticated Parent and active relationship before returning Driver data. Decide access to pre-link history, revocation and re-link history; existing pair uniqueness needs review if relationship history is added. Do not duplicate trip data per Parent. |

Accepting an invitation should reuse `parentinvitations` and `parentdriverlinks`
within one transaction, validating authenticated Parent email ownership, digest,
Pending state and expiry. Consider an accepted-user FK for traceability. Expired
Pending rows do not release Pending-email uniqueness until status changes. SMTP
acceptance (`sent_at`) is distinct from Parent acceptance (`accepted_at`).

Users already support basic registration/login/profile fields. Do not add a
second Driver/Parent account table. Agree session versus JWT design before adding
`sessions` or `refresh_tokens`; immediate logout requires appropriate server-side
revocation checks. Authentication API implementation and grants are separate work.

Agree UTC/time conversion policy before introducing high-resolution sample times;
current DATETIME and TIMESTAMP fields are preserved. New user FKs must match
`INT UNSIGNED`. Choose sample/trip ID capacity based on expected volume and Node.js
integer serialization. Define indexes from history, route and Parent query needs.
Plan dependencies as trip/consent structures, then samples/upload structures and
scores; permissions follow approved APIs. Avoid cascading deletion of historical
trips or telemetry without an explicit retention/deletion design.

## Concrete review proposal: Trip / GPS / Score (not approved or executable)

No tables or grants below have been created. These are proposed contracts for Trip
(LYNN, based on Git authorship) and the Driving Score owner (not identified in this
checkout) to agree before implementation. The current routed Driver screen stores
rounded values every 20 seconds in React state; App.js has a one-second/full-precision
variant. Latest audited main moved that variant into the Driver screen. Neither
version uploads records or persists history; Score displays `--`. Do not derive a
server schema from the old display strings. API payloads must use numeric coordinates,
UTC capture instants, stable client IDs and explicit units.

### Relationships and ownership

`users <- drivervehicles <- trips <- trip_location_samples` and
`trips <- trip_scores`. Existing `parentdriverlinks` authorizes Parent queries by
joining its driver_id to drivervehicles.driver_id. Do not duplicate accounts,
Parent scores, trip-history tables or route tables. Proposed trips stores link_id
only, deriving the Driver from the immutable historical association, avoiding a
second driver_id that could disagree. All FKs use RESTRICT, not automatic cascade
of historical telemetry. Start must use withActiveVehicleLink on one transaction;
never trust a caller's driver identity or just check a link outside the write.

All names/types here are proposed. New large IDs use BIGINT UNSIGNED and JSON decimal
strings; mysql2 bigNumberStrings/supportBigNumbers handling must be designed before
implementation (current pool does not promise this). Existing link_id remains INT
UNSIGNED. Dates are DATETIME(3) UTC with database defaults CURRENT_TIMESTAMP(3) for
receipt/calculation times. Device capture time is distinct from server receipt time.

### trips

| Proposed column | Type / nullability | Purpose |
| --- | --- | --- |
| trip_id | BIGINT UNSIGNED, PK, AUTO_INCREMENT | Server identifier |
| link_id | INT UNSIGNED NOT NULL, FK drivervehicles.link_id | Immutable historical owner/vehicle association |
| client_trip_id | CHAR(36), ASCII binary, NOT NULL | Canonical UUID, stable across offline retry |
| started_at | DATETIME(3) NOT NULL | UTC device start |
| ended_at | DATETIME(3) NULL | UTC device end; NULL while recording |
| status | VARCHAR(16) NOT NULL, default Recording | CHECK: Recording, Completed, Cancelled |
| expected_sample_count | INT UNSIGNED NULL | Finalization declaration from client |
| upload_completed_at | DATETIME(3) NULL | Set by server only after verified finalization |
| created_at | DATETIME(3) NOT NULL, default CURRENT_TIMESTAMP(3) | Server receipt |

Proposed UNIQUE(link_id, client_trip_id), INDEX(link_id, started_at, trip_id).
Validate UUID representation and bind retries to the same authenticated owner/link;
a conflicting payload must return 409, not silently overwrite. If the agreed UUID
scope must span vehicle changes, revisit this unique key before implementation.
CHECK ended_at IS NULL OR ended_at >= started_at; Recording requires ended_at NULL,
Completed requires non-NULL; a finalized upload requires Completed and non-NULL
expected_sample_count. Cancelled permits NULL ended_at when a device never reported
an end. No auto-backfill from current in-memory demos.

Proposed flow: authenticated start -> record/upload ordered batches -> end recording
-> reconcile sample count/sequence and mark upload complete -> score. End is an
idempotent state transition; samples can finish uploading after End but never after
finalization. Serialize finalization and uploads using the same trip row lock. A
zero-sample trip may complete but is unscorable. Define clock-skew tolerance and
whether one Driver can have multiple active trips; no uniqueness rule for active
trips is approved yet. Decide whether unlink cancels/blocks an active trip or merely
prevents new trips; retained link rows must continue to support history.

### trip_location_samples

| Proposed column | Type / nullability | Purpose |
| --- | --- | --- |
| trip_id | BIGINT UNSIGNED NOT NULL, FK trips.trip_id | Owning trip |
| sequence_no | INT UNSIGNED NOT NULL | Zero-based accepted sample sequence |
| captured_at | DATETIME(3) NOT NULL | UTC sensor timestamp |
| received_at | DATETIME(3) NOT NULL, default CURRENT_TIMESTAMP(3) | Server receipt |
| latitude | DECIMAL(10,7) NOT NULL | CHECK -90..90 |
| longitude | DECIMAL(10,7) NOT NULL | CHECK -180..180 |
| accuracy_m | DECIMAL(10,3) NULL | CHECK >= 0 when present |
| speed_kmh | DECIMAL(10,3) NULL | CHECK >= 0 when present; unknown is NULL, not fabricated zero |
| acceleration_magnitude_g | DECIMAL(10,6) NULL | CHECK >= 0; current frontend magnitude, semantics pending |

PRIMARY KEY(trip_id, sequence_no) supplies retry uniqueness and ordered route reads.
Proposed secondary INDEX(trip_id, captured_at, sequence_no) supports time-window
queries; omit it if agreed APIs only read whole routes in sequence order. No separate
sample ID needed. Validate finite numeric input, reasonable sensor bounds and Trip
ownership in the API. Equal-key identical retries may succeed; changed payloads
must conflict rather than overwrite history. Count only accepted samples; gaps in
GPS time do not imply sequence gaps. Finalization must verify expected contiguous
sequence/count under lock, not merely trust client Complete.

The frontend currently computes magnitude including gravity, not raw x/y/z or
necessarily linear acceleration. Scoring must confirm whether that is sufficient.
If axis/gravity-adjusted data or independent sampling rates are required, approve a
separate acceleration contract/table before collecting/scoring; do not pretend
magnitude can recover axes. Define retention and batch limits before rollout.

### trip_scores

| Proposed column | Type / nullability | Purpose |
| --- | --- | --- |
| trip_score_id | BIGINT UNSIGNED, PK, AUTO_INCREMENT | Score identifier |
| trip_id | BIGINT UNSIGNED NOT NULL, FK trips.trip_id | Source trip |
| algorithm_version | VARCHAR(64), ASCII binary, NOT NULL | Immutable version of algorithm/configuration |
| total_score | DECIMAL(5,2) NOT NULL | Proposed CHECK 0..100, pending scoring owner |
| calculated_at | DATETIME(3) NOT NULL, default CURRENT_TIMESTAMP(3) | Server calculation time |

Proposed UNIQUE(trip_id, algorithm_version); its left prefix supports per-trip score
lookup. History queries join trips through link_id and use the trip history index.
Do not add a global calculated_at index until the actual query needs it. Proposed
policy: deterministic calculation once per trip/version; changes to thresholds or
logic require a new version, retaining prior results. No component-score columns
until components/units are agreed; no arbitrary JSON replacement for that contract.
Score only immutable finalized nonempty telemetry. If corrections to samples are
required later, add an approved input revision/checksum model before permitting them.
Parent/Driver history must explicitly select which algorithm version is displayed;
MAX(version) is not a reliable latest-version rule.

### Proposed minimum privileges (not applied)

| Table | SELECT | INSERT | UPDATE |
| --- | --- | --- | --- |
| trips | Explicit contract columns needed for ownership/history/finalization, including predicates | link_id, client_trip_id, started_at | ended_at, status, expected_sample_count, upload_completed_at |
| trip_location_samples | Explicit columns for retry comparison, route and scoring | trip_id, sequence_no, captured_at, latitude, longitude, accuracy_m, speed_kmh, acceleration_magnitude_g | None |
| trip_scores | trip_score_id, trip_id, algorithm_version, total_score, calculated_at | trip_id, algorithm_version, total_score | None |

IDs/default timestamps require no INSERT grants. Derive exact SELECT lists from
implemented SQL rather than granting SELECT *. Existing parentdriverlinks and
users reads can be reused. If scoring runs under a separate worker identity, give
score INSERT only to that worker; do not grant API clients direct score writes.
No DELETE, DDL, GRANT OPTION, password-hash reads or broad table grants are needed
for these features. Migrations run as administrator, never as the app user.

### Migration sequence and approval checklist

Proposed files, NOT created:
1. migrations/001-trip-recording.sql: trips, FK, checks, history/idempotency indexes.
2. migrations/002-trip-location-samples.sql: samples, FK, ranges and sample keys.
3. migrations/003-trip-scores.sql: scores, FK, version uniqueness and score bounds.
4. Update permissions/002-current-features.sql only with queries that ship; optional
   separate scoring-worker permissions follow the approved deployment design.

Before creating SQL, agree IDs, timestamp source/precision, offline start and retry
scope, active-trip policy, cancellation/unlink, sample units/sequence/batching,
acceleration needs, completion validation, score algorithm/range/version policy,
Parent access to pre-link history, consent/retention and authentication contracts.

Proposed runner: explicit Docker UUID/database preflight; backup; serialized
migration execution; approved version/checksum ledger (not yet implemented); inspect
existing objects before each operation. If a table exists and matches, adopt/skip
with evidence; if it differs, stop for a targeted migration. IF NOT EXISTS alone
is not drift detection. Record a version only after postflight verification. MySQL
DDL may implicitly commit: define resume steps for partial application, not a
promise of full rollback or destructive down migrations. Never reset IDs, drop
volumes, rename existing tables or disable foreign keys to force a migration.

Fresh installations should run the five-table baseline then exactly this same
approved migration chain before current grants. Existing volumes run only unapplied
migrations and additive grants via a separate explicit upgrade command, not init
replay. Verify columns/FKs/indexes, row preservation, grants, existing API regression,
concurrent starts/uploads/finalization, duplicate retries and scoring readiness.
Use a disposable additional test database for migration rehearsal without touching
existing records; the current volume must remain intact. No runner/ledger/schema
change is authorized by this proposal alone.
