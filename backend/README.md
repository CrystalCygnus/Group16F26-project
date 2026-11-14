# Driver Safety Backend

Node.js, Express and MySQL backend for vehicle linking, vehicle unlinking and parent invitations.
Log in issues session tokens and `GET /api/me` shows how to protect a route with them, but the vehicle-link and parent
invitation routes are **not** behind authentication yet: every `driverId` they receive is development-only and must not
be treated as a verified identity.

## Local configuration

Install dependencies and copy the example configuration:

```powershell
Set-Location 'D:\sofeware ide\repos\drivesafe\Group16F26-project\backend'
npm install
Copy-Item .env.example .env
```

`backend/.env` is ignored by Git. Keep database and SMTP passwords only in that local file. Never place credentials,
raw invitation tokens or invitation links in source code, commits, screenshots or logs.

The database must remain `driver_monitoring_dev`, and the application must use the restricted
`vehicle_link_app@localhost` account rather than root. Existing migrations and permission scripts are reviewed and
executed manually; starting the application never creates a database or changes grants.

Start the server:

```powershell
npm start
Invoke-RestMethod http://localhost:3000/api/health
```

The health endpoint confirms HTTP availability only; it does not prove MySQL or SMTP connectivity.

## API overview

| Method and route | Feature | Success |
| --- | --- | --- |
| `GET /api/health` | Health check | 200 |
| `POST /api/register` | Register an account | 201 |
| `POST /api/login` | Log in and receive a session token | 200 |
| `GET /api/me` | The account behind the session token | 200 |
| `POST /api/logout` | Log out: revoke the current session | 204 |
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

The restricted account needs this permission before registration works against the real database. Review and run
`database/registration-permissions.sql` manually:

```sql
GRANT INSERT (`full_name`, `email`, `password_hash`, `role`)
ON `driver_monitoring_dev`.`users`
TO 'vehicle_link_app'@'localhost';
```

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

## Link Vehicle — AB#28

```http
POST /api/vehicle-links
Content-Type: application/json

{"driverId":1,"vehicleId":10}
```

The API verifies the Driver and vehicle, rejects an existing active association, and inserts into `drivervehicles`.
Repeating an active link returns 409. Missing records return 404, a non-Driver returns 422, invalid input returns 400,
and safe database failures return 503.

The table currently has no database constraint that uniquely represents only active associations. Every application
writer must follow the same Driver-first locking rule; direct SQL writes bypass this protection.

## Unlink Vehicle / UC-10 — AB#31

`linkId` is the association ID, not `vehicle_id`:

```http
DELETE /api/vehicle-links/7
Content-Type: application/json

{"driverId":1}
```

The API verifies ownership and changes only `drivervehicles.unlinked_at`. It does not delete the association, so its ID
and historical trip references remain available. Repeating the request returns 409 without changing the unlink time.
Invalid IDs return 400; an association not owned by the supplied Driver returns 404 without disclosing another
Driver's data.

The restricted account requires this AB#31 permission:

```sql
GRANT UPDATE (`unlinked_at`)
ON `driver_monitoring_dev`.`drivervehicles`
TO 'vehicle_link_app'@'localhost';
```

`withActiveVehicleLink(pool, driverId, linkId, operation)` is available for a future Start Trip API. It verifies and
locks an active association on the same transaction and connection as the supplied operation. No Start Trip backend
route exists yet, so the project must not claim that local mobile recording is already blocked.

Read-only persistence verification:

```powershell
node .\verify-vehicle-link.js <driverId> <linkId>
```

## Invite Parent — AB#34 Tasks #35 and #36

```http
POST /api/parent-invitations
Content-Type: application/json

{"driverId":1,"parentEmail":"parent@example.test","consentGiven":true}
```

`consentGiven` must be JSON Boolean `true`. Emails are trimmed, lowercased and validated. The API verifies the Driver,
checks a registered Parent and `parentdriverlinks`, and prevents an already linked Parent.

The service creates a 32-byte cryptographically secure random token and stores only its SHA-256 hash in
`parentinvitations.token_hash`. The plaintext token exists only in process memory for the email and is never returned
by the API or logged. Invitations expire after 24 hours.

The prototype stores consent directly as `parentinvitations.consent_given_at`, differing from the original ER diagram's
separate `ConsentRecords` entity. A separate table may later support consent-text versions or withdrawal history.

```text
parentinvitations: invitation_id, driver_id, parent_email, token_hash, status,
                   consent_given_at, created_at, expires_at, sent_at, accepted_at
parentdriverlinks: parent_driver_link_id, parent_id, driver_id, linked_at
```

## Nodemailer and Mailtrap sandbox — Task #37

Mailtrap Email Sandbox captures development messages. A `sandbox-accepted` API result means only that its SMTP server
accepted the message; it does not mean a real recipient received or opened it.

Required local `.env` keys:

```dotenv
SMTP_HOST=sandbox.smtp.mailtrap.io
SMTP_PORT=2525
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM_NAME=Driver Safety App
SMTP_FROM_EMAIL=no-reply@driver-safety.test
INVITATION_ACCEPT_BASE_URL=http://localhost:3001/accept-parent-invitation
```

The localhost acceptance URL is a development placeholder. No acceptance page currently exists, and this work does
not modify `DriverSafetyApp/`.

`sent_at` changes only after Nodemailer's `accepted` result includes the intended address. SMTP failure leaves the
Pending row unsent. Repeating the request rotates the hash and expiry on that row, invalidating the earlier token. An
already accepted invitation returns 409. If SMTP accepts but the database status update fails, the API returns 503 and
reports uncertain delivery rather than claiming success.

Required Task #37 column privileges before a live sandbox test:

```sql
GRANT SELECT (`sent_at`),
      UPDATE (`token_hash`, `expires_at`, `sent_at`)
ON `driver_monitoring_dev`.`parentinvitations`
TO 'vehicle_link_app'@'localhost';
```

Invitation diagnostics contain only a failure stage, sanitized code and predefined safe message—never SQL text,
credentials, raw tokens, links or email content.

## Tests

```powershell
npm test
```

The full mock-based suite covers Health Check, Link Vehicle, Unlink Vehicle, Parent Invitation persistence/retry, SMTP
templates and sandbox acceptance. It does not alter the live database or send email. Database persistence and Mailtrap
delivery remain separate manual integration tests.
