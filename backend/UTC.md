# Backend UTC date contract

## Root cause and fix

JavaScript Date represents an instant, not a local wall-clock timestamp. The
invitation service already computes expiry with `createdAt.getTime() + 86400000`,
which is 24 elapsed hours, including DST transitions. Do not replace this with
local setDate/setHours or a fixed five-hour adjustment.

Previously mysql2 used its default `timezone: local` (America/Toronto on Windows)
to encode Dates. Docker MySQL interpreted those wall-clock values in UTC sessions.
Server-default created_at was UTC, but app-written consent/expires/sent values
were five hours early in winter (four in summer). The resulting DB lifetime was
68400 seconds in the reproduced winter case. Parsing values in the same local
zone could hide this error in API responses.

The pool now enforces both independent parts:

1. db.js uses mysql2 `timezone: 'Z'` for Date serialization/deserialization in both
   text queries and prepared statements.
2. utc-pool.js awaits `SET SESSION time_zone = '+00:00'` for every connection
   checkout, including pooled query/execute helpers, before returning a connection
   to business code. It also resets reused connections whose session has drifted.
   Failed setup destroys the connection and prevents business SQL. Query failures
   still release checked-out connections. No global/server timezone is changed.

The fixed offset +00:00 needs no named time-zone-table installation. Standard
session time_zone changes need no new application grants. There is one extra
session-setup round trip per checkout, not per statement inside an existing
transaction. Transactions keep their existing connection and Driver-first locks.
Do not change the connection timezone in business code during a transaction.

## Storage and API conventions

- All application-written TIMESTAMP values are UTC; MySQL TIMESTAMP converts using
  the session timezone, so clients must use the explicit UTC session contract.
- Existing DATETIME fields (created_at, linked_at, unlinked_at in core tables) are
  treated as UTC wall-clock representations by convention. MySQL does not attach
  a timezone to DATETIME. CURRENT_TIMESTAMP defaults and unlink updates now run
  in UTC sessions, and mysql2 reads them as UTC Dates.
- JSON remains ISO 8601 with Z. Frontends may format for local display; never send
  a local date string without offset for an instant.
- Future trips/GPS/acceleration must use this same instant convention, appropriate
  subsecond precision and explicit device-capture versus server-receipt fields.
- Workbench may use another session zone for TIMESTAMP display. Use
  `SET SESSION time_zone = '+00:00'` on that inspection connection before comparing
  raw times. This affects only the connection, not stored data or global settings.

## Compatibility and historical data

No tables, grants, API response fields or invitation token behavior change. Restart
running backends to load the new pool code. Docker and native servers both receive
UTC sessions from this code; no native server was contacted in the verification.

Existing wrong TIMESTAMP values are NOT repaired. Existing native DATETIME values
may have been written under a local-time convention; their provenance must be
reviewed before interpreting or migrating historical values. Do not mass-shift by
five hours: DST offsets vary and historical records may mix correct/incorrect
writers. Old invitations are not extended or rewritten automatically. Corrected
Date interpretation can change previously incorrect time values in API output,
while response types/field names remain backward-compatible.

Retries intentionally refresh the existing unsent invitation's expiry relative to
the retry instant. Its original created_at remains unchanged, so 24 hours measured
from original creation is a NEW-invitation check, not a retry invariant. Database
second precision and the delay between app time capture and INSERT can cause a
small difference from 86400 seconds; consent-to-expiry remains 24 elapsed hours.

## Verification performed

- 66 automated tests passed (the original 60 plus 6 UTC regression tests).
- Separate UTC/Toronto child processes test winter, summer and both 2026 DST
  transitions; expiry is 86400000 milliseconds and mysql2 encoding is UTC.
- Session tests cover awaited initialization, reuse, setup failure and business
  failure cleanup; a config test ensures db.js sets timezone Z without .env reads.
- On Docker port 3307, UUID verified: real text/binary Date round trips passed for
  both host zones and DST cases; reused altered sessions and concurrent connections
  were verified as +00:00.
- New fictional invitation #2: created/consent 2026-11-06 23:49:26 UTC, expiry
  2026-11-07 23:49:26 UTC, sent 23:49:27 UTC. DB difference exactly 86400 seconds;
  API creation-to-expiry exactly 86400000 ms; Mailtrap Sandbox accepted.
- Old invitation #1 retained at 68400 seconds; no historical rows were corrected.
- New vehicle link #2: POST 201, DELETE 200; raw linked/unlinked times matched UTC
  driver decoding. Test rows remain. No missing application privileges observed.
- A verification-only attempt to SELECT linked_at with the restricted account was
  denied as designed; administrator read-only inspection completed that check.
  No grants were broadened.

Run `node database/verification/run-mock-tests.cjs` from the repository root for
safe offline tests. Live checks require an explicitly selected Docker test target;
do not run them against port 3306 or use real personal accounts.

Sources: [mysql2 connection options](https://sidorares.github.io/node-mysql2/docs/examples/connections/create-connection),
[MySQL date types](https://dev.mysql.com/doc/refman/8.0/en/datetime.html).
