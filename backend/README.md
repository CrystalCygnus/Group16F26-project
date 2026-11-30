# Driver Safety Backend

Node.js + Express + mysql2/promise. Current features: Link Vehicle, Unlink Vehicle,
Invite Parent with Mailtrap Email Sandbox. Login sessions protect the `/api/me`
vehicle routes. Legacy vehicle-link and parent-invitation routes still accept a
caller-supplied driverId for development; that ID is not verified identity.

## Link Vehicle button

On the Driver home screen, tap **Link Vehicle**, then tap a vehicle identified by
its plate, year, make and model. The committed link is displayed on the home screen
and survives reopening the app. **Start Trip** uses the newest active link.
Vehicles must already exist in the database; this screen does not register vehicles.
For local testing when the picker is empty, open
[`database/seeds/002-link-vehicle-demo.sql`](../database/seeds/002-link-vehicle-demo.sql)
in MySQL Workbench and run it as an administrator on the local database used by
the backend. It adds three fictional vehicles (`TEST-1001`, `TEST-1002`,
`TEST-1003`); sequential reruns skip existing matching plates. Then log in with
your registered **Driver** account, reopen **Link Vehicle** (or tap **Refresh
vehicles** if shown), and select a test vehicle. The script creates no accounts
or associations, so you can test linking, unlinking and linking again in the app.

Loading failures have a **Refresh vehicles** retry, and failed link requests leave
the picker open with the server's error message.

The picker uses authenticated Driver-only routes:

- `GET /api/me/vehicles`: returns `{ vehicles: [{ vehicleId, plateNumber, make,
  model, year, linkId }] }`. `linkId` is this Driver's newest active association
  for that vehicle, or `null`; newest associations appear first.
- `POST /api/me/vehicle-links`: accepts `{ vehicleId }`, returns `201 { link }`.
  The Driver ID comes from the session token. The legacy `/api/vehicle-links`
  development route remains available for existing integrations.

Existing databases need the following additive grant, run by an administrator
against the intended database. Use the account Host matching your installation
(`localhost` for native MySQL; `%` for this repository's Docker setup):

```sql
GRANT SELECT (`vehicle_id`, `plate_number`, `make`, `model`, `year`)
ON `driver_monitoring_dev`.`vehicles` TO 'vehicle_link_app'@'localhost';
```

Fresh Docker installations receive this grant through
`database/permissions/002-current-features.sql`. Existing Docker volumes need the
grant above with `@'%'`; restarting the container does not rerun initialization.
Do not delete the database volume. Restart the backend after updating the code.

Verification: `cd backend` then `npm test`. `vehicle-picker.test.js` exercises the
HTTP flow from no active link through linking, reloading and starting a trip,
as well as authentication, roles, duplicate links and client network errors.

## Docker MySQL alternative (Windows host backend)

For a separate MySQL 8.4 instance on 127.0.0.1:3307, follow the
[Docker setup guide](../database/docker/README.md). Only MySQL runs in Docker;
Express/Expo remain on Windows. The guide includes startup, local secrets, optional
seed, Docker-specific account matching and terminal-only DB overrides without
editing backend/.env. The localhost-account instructions below are for native
MySQL, not the Docker gateway account. Do not run native init against Docker manually.

## Local Development Setup (Windows)

### Prerequisites

- Git for Windows and access to this repository.
- Node.js with npm. Express 5 requires Node >=18; use a maintained Node version
  meeting the checked-in lockfile dependencies. Record `node --version` and
  `npm.cmd --version` in your test evidence. No Node version is pinned here.
- A running local MySQL Server 8.0.46 or 8.4, with administrator access for setup.
  Workbench is a client, not a replacement for the server Windows service.
- MySQL Workbench for manual SQL execution and separate admin/application connections.
- A Mailtrap Email Sandbox account/inbox with its SMTP integration credentials.
  Use Email Sandbox, not a production sending service. Credentials are local only.

PowerShell examples use `npm.cmd` to avoid Windows blocking npm.ps1. It invokes
npm without changing the machine's execution policy.

## API overview

| Method and route | Feature | Success |
| --- | --- | --- |
| `GET /api/health` | Health check | 200 |
| `POST /api/register` | Register an account | 201 |
| `POST /api/login` | Log in and receive a session token | 200 |
| `GET /api/me` | The account behind the session token | 200 |
| `PATCH /api/me` | Edit profile: name, email, password | 200 |
| `POST /api/logout` | Log out: revoke the current session | 204 |
| `GET /api/trips` | Trip History: a Driver's completed trips, or a Parent's linked Drivers' | 200 |
| `GET /api/trips/:tripId` | Trip Details of one completed trip (Driver, or Parent of that Driver) | 200 |
| `POST /api/vehicle-links` | Link Vehicle (AB#28) | 201 |
| `DELETE /api/vehicle-links/:linkId` | Unlink Vehicle / UC-10 (AB#31) | 200 |
| `POST /api/parent-invitations` | Invite Parent (AB#34) | 201 |

All database statements use parameterized queries. Transactional writers lock the Driver row first so operations for
the same Driver use a consistent lock order.

## Register

```http
POST /api/register
Content-Type: application/json

{"fullName":"Alex Driver","email":"alex@example.test","password":"at-least-8-characters","role":"Driver"}
```

A Parent registers the same way with `"role":"Parent"`:

```json
{"fullName":"Sam Parent","email":"Sam@Example.test","password":"at-least-8-characters","role":"Parent"}
```

`201` returns `{"user":{"userId":…,"fullName":…,"email":…,"role":…}}`. The password and its hash are never returned.

| Status | Meaning |
| --- | --- |
| 400 | Missing or invalid field. The body is `{"error":…,"fields":{"email":"…"}}`, listing every problem at once. |
| 409 | An account with this email already exists. |
| 503 | Safe database failure (no SQL, credentials or hashes in the response or log). |

Validation: full name 1–100 characters; a valid email (max 254); password 8–128 characters and not only spaces;
role must be exactly `Driver` or `Parent` (case-sensitive, because other modules compare against those strings).

Emails are trimmed and lower-cased before validation, storage and the response, the same normalisation Parent
invitations use. A Parent who registers as `Mum@Example.com ` is therefore stored as `mum@example.com` and is found by
an invitation sent to that address, and `MUM@example.com` counts as a duplicate of it.

Passwords are hashed with Node's built-in `scrypt` (N=2^15, r=8, p=3, random 16-byte salt) and stored as
`scrypt$N$r$p$salt$hash`. The parameters travel with each hash so they can be raised later; `password.js` also exports
`verifyPassword` for the future login endpoint. No extra npm package is required.

Duplicate emails are detected by the existing `UNIQUE KEY uq_users_email`, not by a SELECT followed by an INSERT, so two
simultaneous requests cannot both succeed. Because the index uses the `utf8mb4_0900_ai_ci` collation, MySQL treats
emails that differ only by case or accents as the same address.

Registration's four-column INSERT grant is included in the canonical
`database/permissions/002-current-features.sql`. Fresh Docker installs apply it
automatically to `vehicle_link_app@%`. Existing Docker volumes must receive the
additive grant described in `database/docker/README.md`; restarting does not replay
initialization. `database/registration-permissions.sql` is now a notice only.
Registration does not require password-hash SELECT or profile UPDATE privileges.

## Log in

```http
POST /api/login
Content-Type: application/json

{"email":"alex@example.test","password":"the-password-from-registration"}
```

`200` returns the session token once, together with the account:

```json
{"token":"<43 characters>","expiresInSeconds":604800,"user":{"userId":1,"fullName":"Alex Driver","email":"alex@example.test","role":"Driver"}}
```

The response is sent with `Cache-Control: no-store`. The app keeps the token and later sends it as
`Authorization: Bearer <token>`.

| Status | Meaning |
| --- | --- |
| 400 | Email or password missing. The body is `{"error":…,"fields":{"email":"…"}}`. |
| 401 | `Incorrect email or password.` The same answer for an unknown email, a wrong password and an account without a usable password hash. |
| 503 | Safe database failure (no SQL, credentials, hashes or tokens in the response or log). |

How it works:

- The email is trimmed and lower-cased, like registration, then looked up with a parameterised query.
- The password is checked with `verifyPassword` (scrypt, see `password.js`). When the email is unknown the API still
  runs one scrypt verification against a decoy hash, so response time does not reveal which emails are registered.
- A session token is 32 random bytes (base64url, 43 characters). Only its SHA-256 digest is stored in
  `sessions.token_hash`, the same convention as parent invitations; the plaintext token exists only in this response.
- Sessions last 7 days (`SESSION_TTL_SECONDS` in `session-token.js`). The expiry is computed by MySQL from its own
  clock, so the Node and MySQL servers cannot disagree about time zones.

Not included: there is no attempt limit yet, so a client can try passwords as fast as scrypt allows. Add rate limiting
(per email and per address) before exposing the API beyond local development.

Two manual database steps are needed before this works against the real database. Review and run them as an
administrator, in this order:

1. `database/sessions.sql` creates the `sessions` table (preflight query first).
2. `database/login-permissions.sql` grants the restricted account `SELECT` on the five `users` columns the login query
   reads and `INSERT (user_id, token_hash, expires_at)` on `sessions`.

Until they are run, the endpoint answers `503`.

## Authentication middleware and `GET /api/me`

Authenticated requests send the token from log in as `Authorization: Bearer <token>`.

```http
GET /api/me
Authorization: Bearer <token>
```

`200` returns `{"user":{"userId":…,"fullName":…,"email":…,"role":…}}` (with `Cache-Control: no-store`).

| Status | Meaning |
| --- | --- |
| 401 | `Log in to continue.` with `WWW-Authenticate: Bearer`. The same answer for a missing header, a malformed token, an unknown token, an expired session and a revoked session. |
| 503 | Safe database failure (the Authorization header, token and SQL are never logged). |

`auth.js` exports two Express middlewares:

- `createAuthMiddleware({ getPool })` hashes the presented token (SHA-256), finds an unrevoked, unexpired session with a
  parameterised query joined to `users`, and sets `req.auth = { sessionId, user }`.
- `requireRole('Driver')` (placed after it) answers `403` unless `req.auth.user.role` is one of the listed roles.

Use them like this: `app.get('/api/driver/...', requireLogin, requireRole('Driver'), handler)`.

The existing vehicle-link and parent-invitation routes are intentionally left as they are: protecting them means
deciding that the authenticated user, not a caller-supplied `driverId`, owns the request, which changes their contract.

Run `database/auth-permissions.sql` (manually, as an administrator, after `login-permissions.sql`) so the restricted
account can `SELECT` the session columns the middleware reads. Until then the middleware answers `503`.

## Edit profile

```http
PATCH /api/me
Authorization: Bearer <token>
Content-Type: application/json

{ "fullName": "Alex D.", "email": "alex@example.com", "newPassword": "a new password", "currentPassword": "the old one" }
```

Every field is optional but at least one of `fullName`, `email` and `newPassword` is needed; only what is sent
changes. The account is the one behind the token. `role`, `userId` and any other field in the body are ignored, so
the role cannot be changed here.

| Field | Rules |
| --- | --- |
| `fullName` | Same as registration: trimmed, 1-100 characters. |
| `email` | Same as registration: trimmed and lower-cased, a practical address check. Must not belong to another account. |
| `newPassword` | Same as registration: 8-128 characters, not only spaces. Stored as a new scrypt hash, never in clear. |
| `currentPassword` | Required when the email or the password really changes (a value equal to the current one is not a change). Not needed for a name-only change. |

`200` returns `{ "user": { "userId", "fullName", "email", "role" } }` as saved. Sending the current values is
accepted and writes nothing.

| Status | Meaning |
| --- | --- |
| 400 | Invalid body: `{ "error", "fields": { "<field>": "<message>" } }`, every problem at once. A missing or wrong `currentPassword` is reported on that field (`Current password is incorrect.`). |
| 401 | No token, or the token is malformed, unknown, expired or revoked (same answer as `GET /api/me`). |
| 409 | Another account already has that email. The `UNIQUE` index on `users.email` decides, so two accounts cannot end up with the same address even if both change at once. |
| 503 | Safe database failure (no SQL, request data, hash or token in the response or log). |

The current password is required for the email and password because a stolen session token alone must not be enough to
take over the account. There is still no rate limiting, so repeated wrong current passwords are not slowed down. A
password change does **not** end the account's other sessions yet; they stay valid until they expire or are logged out.

Run `database/profile-permissions.sql` (manually, as an administrator, after `login-permissions.sql`) so the restricted
account can `UPDATE (full_name, email, password_hash)` on `users`. Until then the endpoint answers `503`.

## Log out

```http
POST /api/logout
Authorization: Bearer <token>
```

`204` with no body: the session behind the token is revoked (`sessions.revoked_at` is set), so from then on that token
gets `401` on every route that uses the auth middleware, including `GET /api/me`.

| Status | Meaning |
| --- | --- |
| 401 | No token, or the token is malformed, unknown, expired or already revoked (same answer as `GET /api/me`). |
| 503 | Safe database failure (no SQL, token or header in the response or log). |

Only the session behind the presented token is revoked: the same account stays logged in on its other devices. The app
signs out locally first and calls this endpoint in the background, so logging out also works offline. In that case the
token is gone from the device but stays valid on the server until it expires (7 days) or the next successful call.

Run `database/logout-permissions.sql` (manually, as an administrator, after `auth-permissions.sql`) so the restricted
account can `UPDATE (revoked_at)` on `sessions`. Until then the endpoint answers `503`.

## Trip history and details for a Parent

`GET /api/trips` and `GET /api/trips/:tripId` (UC-11, AB#52 and AB#53) answer both roles. Both need a session token.
The answer depends on the account behind the token, never on a parameter: `driverId` in the query is ignored.

| Role | `GET /api/trips` | `GET /api/trips/:tripId` |
| --- | --- | --- |
| Driver | Their own completed trips, newest first (unchanged). | One of their own completed trips. |
| Parent | The completed trips of every Driver linked to them in `parentdriverlinks`, merged newest first. `{ "trips": [] }` when no Driver is linked. | One completed trip of a linked Driver. |

For a Parent each trip is the same object a Driver gets plus `driverId` and `driverName`, so the app can show who
drove it. The queries are the Driver ones from `trips.js` (`listCompletedTrips`, `getTripDetails`), called unchanged
once per linked Driver; `parent-trips.js` only finds the linked Drivers (`parentdriverlinks`, joined to `users` for the
name) and merges the lists. No GPS points are returned, only the distance and speeds already part of Trip Details.

The Parent access is read only: `POST /api/trips` (Start Trip), `POST /api/trips/:tripId/end` and the consent routes
stay Driver only and answer `403` to a Parent.

| Status | Meaning |
| --- | --- |
| 400 | `tripId` is not a positive integer. |
| 401 | No token, or the token is malformed, unknown, expired or revoked. |
| 403 | Neither a Driver nor a Parent (a role this route does not serve). |
| 404 | Details only: no completed trip with that ID **that this account may see**. A missing trip, a trip that is not completed, and a trip of a Driver who is not linked to the Parent all answer the same `Trip not found.`, so a Parent cannot probe for other people's trips. |
| 503 | Safe database failure (no SQL, token or hash in the response or log). |

No new database permission is needed: the Parent queries read columns that `database/permissions/002-current-features.sql`
already grants (`parentdriverlinks`, `drivervehicles`, `trips`) plus `users.full_name`, which log in already requires
(`database/login-permissions.sql`). Access ends as soon as the `parentdriverlinks` row is removed; nothing is cached.

## Link Vehicle — AB#28

```http
POST /api/vehicle-links
Content-Type: application/json

{"driverId":1,"vehicleId":10}
```

Use the team's merged branch once this feature branch is merged. If already cloned,
use that checkout; do not discard local changes.

### 2. Fresh database only: manual Workbench execution

Connect as local administrator. First inspect:

```sql
SELECT VERSION(), @@lower_case_table_names, @@session.time_zone;
SHOW DATABASES LIKE 'driver_monitoring_dev';
```

If the database exists, STOP and use the existing-database section below.
Enable stop-on-error in Workbench. Do not execute all SQL files recursively.

| Order | File relative to repository root | Action |
| --- | --- | --- |
| 1 | database/init/001-core-tables.sql | Database plus users, vehicles, drivervehicles |
| 2 | database/init/002-parent-invitations.sql | parentdriverlinks, parentinvitations |
| 3 | database/permissions/001-create-local-app-user.sql | Run lookup alone; CREATE alone only if account absent |
| 4 | database/permissions/002-current-features.sql | All current feature column grants, including email retry/status |
| 5, optional | database/permissions/003-future-auth.sql | Future registration/login grants only; no auth API |
| 6, optional | database/seeds/001-local-demo.sql | One fictional Driver, Parent and Vehicle |

Inspect SHOW CREATE TABLE after each schema file. Account creation generates a
password locally; privately save it in a credential store/local ignored .env.
Never export its result grid. Existing accounts skip CREATE; do not reset them.
Seed transaction statements must stop on errors; manually ROLLBACK rather than
continuing to COMMIT. Seed is sequentially repeatable, not concurrency-safe.
It skips existing matching data without correcting it. Accounts deliberately cannot
log in. No links, invitations or tokens are seeded; IDs need not start at 1.

Canonical details: [initialization](../database/INITIALIZATION.md),
[permissions](../database/permissions/README.md),
[future schema](../database/future-schema.md). Old top-level SQL entry points and
backend/unlink-permissions.sql are notices only; do not run them instead.

### Existing database: preserve data

Do not run init scripts or rerun seed to repair an existing database. Follow
[UPGRADE.md](../database/migrations/UPGRADE.md): inventory actual table names,
columns, constraints and grants; compare with the five canonical definitions.
A matching five-table database needs no schema migration. Do not rename tables.
If case-sensitive names, missing tables or other drift exist, stop and prepare a
reviewed targeted migration; do not drop/recreate, merge or disable foreign keys.

As administrator inspect SHOW GRANTS, run only permissions/002-current-features.sql
for missing current privileges, and optionally 003-future-auth.sql. If the account
is genuinely absent, use the separate account-creation procedure. Existing passwords
and wider grants are preserved. Reconnect backend sessions after privilege changes.

### 3. Local environment and dependencies

```powershell
Set-Location .\backend
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
npm.cmd ci
```

Edit the ignored .env privately. Never overwrite an existing .env. Use these keys
from .env.example (values below intentionally omit credentials):

| Setting | Local value/source |
| --- | --- |
| PORT | 3000, or your chosen free HTTP port |
| DB_HOST / DB_PORT | 127.0.0.1 / local MySQL port, usually 3306 |
| DB_NAME | driver_monitoring_dev; db.js rejects other database names |
| DB_USER | vehicle_link_app; root is rejected |
| DB_PASSWORD | Your locally generated/supplied application password |
| SMTP_HOST / SMTP_PORT / SMTP_SECURE | Sandbox integration values; example uses sandbox.smtp.mailtrap.io / 2525 / false |
| SMTP_USER / SMTP_PASSWORD | Your private Mailtrap Sandbox SMTP credentials |
| SMTP_FROM_NAME / SMTP_FROM_EMAIL | Development sender; defaults in .env.example |
| INVITATION_ACCEPT_BASE_URL | http://localhost:3001/accept-parent-invitation (placeholder) |

Quote values containing dotenv comment characters such as #. Exported process
environment variables take precedence over .env; check local overrides privately.
Do not paste credentials, hashes or invitation links in logs, Git or screenshots.
npm ci uses backend/package-lock.json; do not replace it with npm install to hide
lockfile mismatch errors. Dependency download failures require network access.

### 4. Tests, connectivity and startup

```powershell
# From backend: guarded execution of the exact npm test suite, without .env reads
node ..\database\verification\run-mock-tests.cjs
# Normal team workflow (loads local .env on server-module import):
npm.cmd test
npm.cmd start
```

The guarded runner is the command used for AB#65 safe verification. It disables
dotenv.config and blocks real mysql2 pool/connection creation and Nodemailer
transports in test child processes. Loopback HTTP tests still run. It does not
change the application. Neither mock tests nor health prove live DB/SMTP access.

In Workbench create a NEW application connection using the same host/port as .env,
user vehicle_link_app, and its locally held password. Run the application section
of [read-only checks](../database/verification/001-read-only-checks.sql):

```sql
SELECT VERSION(), USER(), CURRENT_USER(), DATABASE();
SHOW GRANTS FOR CURRENT_USER;
SELECT user_id, role, email FROM driver_monitoring_dev.users LIMIT 0;
```

CURRENT_USER() must resolve to vehicle_link_app@localhost. The verification file
separates restricted reads from administrator-only metadata/data inspection.
LIMIT 0 returns no records and checks reads only. For optional Node connectivity
verification, `node .\diagnose-db.js` reads your local .env and connects read-only;
run it yourself only after confirming the target. It does not verify write/lock
privileges. This command was NOT run during AB#65.

## Manual API and persistence tests

These operations WRITE test rows. Run them only in an explicitly chosen test
instance, not against a populated development database by accident. For isolated
clean-install acceptance, first approve a separate Windows VM with its own MySQL
service/data directory and checkout. Keep driver_monitoring_dev inside that VM;
never reuse the development data directory or credentials. Test 8.0.46 and 8.4
separately. No VM/server is provisioned automatically by this repository.

With backend running, open a second PowerShell terminal:

```powershell
$base = 'http://localhost:3000'
Invoke-RestMethod "$base/api/health"
# Expected 200: { status: 'ok' }; HTTP availability only.
```

As administrator in Workbench query seed user/vehicle IDs using the read-only
verification file. Copy the Driver and Vehicle IDs into prompts below; never use
the Parent ID as driverId:

```powershell
$driverId = [int](Read-Host 'Actual seeded Driver user_id')
$vehicleId = [int](Read-Host 'Actual seeded vehicle_id')
$linkResult = Invoke-RestMethod -Method Post -Uri "$base/api/vehicle-links" `
  -ContentType 'application/json' `
  -Body (@{ driverId = $driverId; vehicleId = $vehicleId } | ConvertTo-Json)
$linkId = $linkResult.link.linkId
# Expected 201. Repeating this POST while active should return 409.

Invoke-RestMethod -Method Delete -Uri "$base/api/vehicle-links/$linkId" `
  -ContentType 'application/json' `
  -Body (@{ driverId = $driverId } | ConvertTo-Json)
# Expected 200; repeating DELETE should return 409.

$parentEmail = 'pat.parent@example.test'
Invoke-RestMethod -Method Post -Uri "$base/api/parent-invitations" `
  -ContentType 'application/json' `
  -Body (@{ driverId = $driverId; parentEmail = $parentEmail;
            consentGiven = $true } | ConvertTo-Json)
# Expected 201, delivery status sandbox-accepted when Sandbox SMTP accepts.
```

PowerShell throws on 4xx/5xx responses; inspect the HTTP status and sanitized JSON
error. 400 means invalid input, 404 missing/not-owned record, 409 conflicting state,
422 wrong role, 502 SMTP failure, and 503 database/configuration/uncertain status.
Do not paste raw exception dumps with credentials into issue reports.

In Workbench use the administrator section of the read-only checks and filter to
the returned IDs. Refresh queries after each request:

- Link creates one drivervehicles row with unlinked_at NULL.
- Duplicate link returns 409 without another active row.
- Unlink retains the same link_id and fills unlinked_at; repeated unlink leaves it
  unchanged. Re-link after unlink may create a new association ID.
- Invitation creates a Pending row; expiry should be roughly 24 hours after issue.
  After SMTP acceptance sent_at is populated, while accepted_at remains NULL.
  Acceptance API is described below; no acceptance page exists. Never display token_hash for evidence.
- In your Mailtrap **Email Sandbox inbox**, check recipient, subject and message.
  The email contains a live invitation link; do not copy it into test evidence.
  Sandbox acceptance does not mean real-world delivery or Parent acceptance.
- Repeating an already-sent Pending invitation returns 409. An unsent Pending row
  can be retried, rotating its digest/expiry on the same ID. Controlled SMTP-failure
  retry testing belongs in the isolated environment; do not disrupt live settings.

All writers use Driver-first transaction locking. Active driver/vehicle uniqueness
is application-enforced, not a database unique pair constraint. parentdriverlinks
enforces unique Parent-Driver pairs for invitation acceptance.
Invitation consent_given_at is not a complete location-consent history.

### Accepting a Parent invitation (Tasks #39 / #40)

`POST /api/parent-invitations/accept` takes JSON `{ "token": "<email token>" }`.
Success is HTTP 200 with `{ invitation: { invitationId, status: "Accepted" },
link: { parentDriverLinkId, parentId, driverId } }`. Errors retain `{ error }`:
400 invalid/revoked token, 401 no authenticated identity, 403 wrong/invalid Parent,
409 already accepted/already linked, 410 expired, 422 invalid Driver, 503 database failure.

Authentication is not implemented in this repository. The default server therefore
returns 401 without database access. `createApp({ resolveAuthenticatedUser })` is a
server-side integration boundary for future authentication: it must verify the
session/access token and return `{ userId }`, or null. Never implement it by trusting
body IDs, unverified headers or decoded-but-unverified tokens. Email possession alone
does not authenticate the accepting account. Tests inject a trusted identity only.

The transaction locks the Driver, validates/locks the Parent and invitation, checks
the existing relationship, conditionally marks the invitation Accepted using the
database UTC clock, inserts the unique pair, and commits. Failure rolls everything
back. Expiry is exclusive (`expires_at > CURRENT_TIMESTAMP`); the existing 24-hour
issuance lifetime is unchanged. The schema has no inactive-link flag: every existing
pair counts as linked. No migration or record rewrite is necessary.

Apply the reviewed additive grants in `database/permissions/002-current-features.sql`
through a Docker database administrator before enabling acceptance. Current application
credentials may lack token/expiry reads, status updates and association inserts.
Do not run initialization SQL on an existing database.

PowerShell, from the repository root (explicitly targets Docker, never host port 3306):

```powershell
Set-Location backend
npm.cmd test
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '3307'
$env:DB_NAME = 'driver_monitoring_dev'
npm.cmd start
```

In a second terminal, verify the unauthenticated API rejects spoofed IDs:

```powershell
curl.exe -i -X POST http://127.0.0.1:3000/api/parent-invitations/accept -H "Content-Type: application/json" --data-raw '{\"token\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"parentId\":2}'
```

Expected: 401. Successful HTTP acceptance requires the authentication integration
above, a real token from the sandbox, and its intended registered Parent. There is
deliberately no development identity bypass. Automated acceptance tests exercise the
service, transaction SQL, HTTP mapping and simulated concurrent lock ordering.

Run the opt-in real Docker integration check from the repository root:

```powershell
node backend/verify-parent-invitation-acceptance.js
```

This requires the running `driver-safety-db-mysql-1` container and its existing root
secret for fixture setup/cleanup. Repository operations use the restricted app pool
on 127.0.0.1:3307; a server UUID check confirms the Docker target before writes.
It creates uniquely named fictional accounts, verifies commit, real concurrency,
duplicate protection, rollback after a real MySQL constraint error, expiry and UTC,
then deletes only its fixtures and compares existing-row snapshots. It does not call
SMTP or expose an HTTP endpoint. Run without other writers so the preservation
comparison is meaningful. Auto-increment counters can advance; they are not reset.
See `database/docker/INTEGRATION-RESULTS.md` for the verified permission update.

## Troubleshooting

| Symptom | Check / safe action |
| --- | --- |
| 1045 Access denied | Correct host/port/user and private password; verify CURRENT_USER and account host with admin. Do not reset an existing password or grant to '%' as a shortcut. |
| ECONNREFUSED / timeout | MySQL Windows service, actual TCP port and local connectivity; Workbench client installation alone does not start a server. |
| 1142 / 1143 missing table/column permission | Admin SHOW GRANTS, run canonical 002-current-features.sql, reconnect pools. Inspect all relevant WHERE/locking columns; never grant ALL. |
| 1146 missing table / 1049 database | Verify instance/schema and actual table-name case. Existing databases use upgrade review; fresh scripts are not repairs. |
| 409 link or invitation conflict | Inspect current test rows. Unlink through API if appropriate; use another fictional recipient for a new invitation. Do not delete historical rows to rerun tests. |
| Duplicate seed / unexpected role or vehicle | Seed skips matching rows and does not repair them. Inspect IDs and values. Never assume ID=1, run seed concurrently, or add global plate uniqueness without jurisdiction design. |
| 502 email / no Sandbox message | Verify private Sandbox SMTP integration values, target inbox and consentGiven=true. Check only sanitized stage/code; an unsent Pending row can retry. |
| 503 after SMTP acceptance | Inspect sent_at and sanitized failure stage. Delivery may be uncertain; don't claim failure means no email or retry blindly. |
| npm.ps1 blocked | Use npm.cmd; no execution-policy change is needed. |
| Health works, feature fails | Health has no DB/SMTP checks. Verify restricted DB reads, grants, schema and SMTP independently. |

## Compatibility and test evidence

SQL review targets MySQL 8.0.46 and 8.4, not MariaDB or MySQL 5.7. Random password
creation is supported since 8.0.18; enforced CHECK constraints since 8.0.16; FOR SHARE
needs SELECT only since 8.0.22. FOR UPDATE still needs SELECT plus an applicable
UPDATE/DELETE/LOCK TABLES privilege; existing column UPDATE grants are retained.
Generated STORED columns, InnoDB FKs, ENUM and utf8mb4_0900_ai_ci are used. Review
actual generated-column collation, table-name case and time-zone behavior per instance.
This is a documentation/static compatibility review, not an execution certificate.

Official references: [CREATE USER](https://dev.mysql.com/doc/refman/8.0/en/create-user.html),
[CHECK](https://dev.mysql.com/doc/refman/8.0/en/create-table-check-constraints.html),
[locking reads](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html).

See [AB#65 verification record and checklist](../database/verification/RESULTS.md).
Git checks exclude .env contents: confirm it is ignored/untracked and inspect
tracked files without printing candidate secret values. This is a scoped scan of
the current checkout, not proof that no secret ever appeared in Git history.

## UTC convention

The backend uses mysql2 timezone Z and awaits MySQL session time_zone +00:00 on
every connection checkout. Dates and ISO JSON describe UTC instants. Invitation
expiry is 24 elapsed hours, including DST; do not use local calendar arithmetic.
Core DATETIME fields are UTC by convention. See [UTC.md](UTC.md) for the root cause,
regression tests, historical-data limitations and Docker verification results.
Restart the backend after updating; existing invitation records are not repaired.
