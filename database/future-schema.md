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
