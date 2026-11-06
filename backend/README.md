# Vehicle Linking Backend: MySQL Development Setup

This version persists links in MySQL, but authentication and authorization are unfinished.
Clients can still supply driverId. This is for local development only and does not complete User Story #28.

## 1. Configure a Dedicated Application Account (Manual Steps)

Connect as an administrator in Workbench and confirm that driver_monitoring_dev uses InnoDB for all three tables.
Review ../database/app-user.sql and run CREATE USER separately. Its result displays a randomly generated password locally.
Do not share the password in chat or commit it to Git. If the account already exists, stop and inspect its privileges instead of overwriting it.
Run each GRANT separately, then verify with SHOW GRANTS. Only the required column privileges are granted.
UPDATE(user_id) is needed for FOR UPDATE locking reads; the API does not update users.
The application cannot read password_hash, delete data, alter tables, or grant privileges.

## 2. Configure the Local Environment

backend/.env is ignored by .gitignore. If missing, copy .env.example to .env.
Enter the dedicated account password as DB_PASSWORD only in your local editor. Use double quotes around passwords containing characters such as #.
Do not use root or change DB_NAME to the old database name. You do not need to rerun schema.sql or seed.sql or clear existing records.

DB_HOST=127.0.0.1 uses local TCP; the account is restricted to localhost.
If host matching fails, ask an administrator to check the matched account instead of broadening it to '%'.

## 3. Start and Test the Server

Run npm start from backend. Restart the server after changing .env.
In another PowerShell window, run:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

This endpoint checks only HTTP availability. An ok response does not confirm a MySQL connection.

First query the actual test IDs in Workbench:

```sql
SELECT user_id, role FROM driver_monitoring_dev.users
WHERE email = 'alex.driver@example.test';
SELECT vehicle_id FROM driver_monitoring_dev.vehicles
WHERE plate_number = 'DEMO-0028';
```

Replace 1 and 10 below with the returned IDs. This POST inserts a real test association:

```powershell
$body = @{ driverId = 1; vehicleId = 10 } | ConvertTo-Json
try {
    $response = Invoke-WebRequest -UseBasicParsing `
        -Uri http://localhost:3000/api/vehicle-links `
        -Method Post -ContentType 'application/json' -Body $body
    [int]$response.StatusCode
    $response.Content
} catch {
    if ($null -ne $_.Exception.Response) {
        [int]$_.Exception.Response.StatusCode
        $_.ErrorDetails.Message
    } else {
        throw
    }
}
```

If no active link exists, the first request returns 201 with linkId, driverId, vehicleId, and active.
Repeating the request returns 409; if a link already exists, the first request also returns 409.
Do not modify or delete existing records merely to obtain 201.
Invalid ID formats return 400; missing drivers or vehicles return 404; a role other than exactly Driver returns 422.
Database configuration, connection, or query failures return 503. Check the service, configuration, and privileges before retrying.
If a connection fails near COMMIT, the write outcome may be uncertain; verify records with SELECT first.

Verify with an administrator connection in Workbench (replace both IDs below):

```sql
SELECT link_id, driver_id, vehicle_id, linked_at, unlinked_at
FROM driver_monitoring_dev.drivervehicles
WHERE driver_id = 1 AND vehicle_id = 10;

SELECT COUNT(*) AS active_count
FROM driver_monitoring_dev.drivervehicles
WHERE driver_id = 1 AND vehicle_id = 10 AND unlinked_at IS NULL;
```

After success, active_count should be 1. Restart Node and repeat the POST; it should still return 409,
confirming MySQL persistence. Investigate existing duplicates rather than automatically deleting them.

## 4. Implementation and Verification Scope

db.js uses dotenv to load .env from its own directory and creates a mysql2/promise pool on demand.
server.js handles HTTP validation and status codes; vehicle-links.js handles transactions.
Each transaction uses one connection, locks the driver row in users first, then checks the vehicle and active links.
Requests for the same driver acquire the lock in sequence; a later duplicate sees the committed link and returns 409.
The ? placeholders in execute(sql, params) keep IDs separate from SQL text.
Commit on success, roll back on errors, and finally release the connection to the pool.

This duplicate-prevention strategy requires InnoDB and every writer to lock the driver first.
The existing table has no active-link unique constraint, so direct SQL writes that bypass the API are not protected.
No existing tables have been migrated or altered. Future write paths must follow the same locking rules
or use a separately designed migration that adds an appropriate unique constraint.

Run `node --test vehicle-links.test.js` for automated tests without connecting to MySQL.
Mock tests cover business branches, commit/rollback behavior, and HTTP health checks. Real connectivity, privileges,
concurrent duplicate requests, and persistence after restart must be verified after configuring the local account.

## Parent Invitation API — Task #35

`POST /api/parent-invitations` accepts this JSON body:

```json
{
  "driverId": 1,
  "parentEmail": "parent@example.com",
  "consentGiven": true
}
```

This endpoint is still development-only because authentication is unfinished and the caller supplies `driverId`.
`consentGiven` must be the JSON Boolean `true`; `false`, missing values, `1`, and the string `"true"` return 400
before token generation or repository access. The API trims and lowercases the email and rejects malformed values.

The service generates a 32-byte cryptographically secure random token and hashes it with SHA-256.
Only the 64-character hash is passed to the MySQL repository. The raw token remains in process memory for the
future email adapter in Task #37 and is never included in the API response or logs. Invitations expire after 24 hours.

The repository starts a transaction and locks the Driver row first, following the existing Link Vehicle writer order.
It verifies that the user exists and has role `Driver`, checks an existing Parent account and future Parent-Driver link,
rejects duplicate Pending invitations, and then inserts the invitation with parameterized SQL.

The logical ER entities `PARENT_INVITATION` and `PARENT_DRIVER_LINK` map to the physical MySQL table names
`parentinvitations` and `parentdriverlinks`, consistent with the existing `drivervehicles` naming convention.
Task #35 requires two fields beyond the earlier ER sketch:

- `consent_given_at`, to preserve when explicit Driver consent was recorded.
- `expires_at`, so an invitation token has a defined validity period.

For this prototype, explicit consent is stored directly on each invitation as
`parentinvitations.consent_given_at`. This deliberately differs from the original ER diagram's separate
`ConsentRecords` entity. A separate consent table should be introduced later if the project must retain consent-text
versions, withdrawal history, legal basis, or consent events that are independent of a parent invitation.

No live schema or permissions were changed in Task #35. Until Task #36 creates both tables and grants the minimum
column privileges, a real valid invitation request will return 503. Validation failures such as missing consent or an
invalid email work without those tables. The expected Task #36 columns are:

```text
parentinvitations: invitation_id, driver_id, parent_email, token_hash, status,
                   consent_given_at, created_at, expires_at, sent_at, accepted_at
parentdriverlinks: parent_driver_link_id, parent_id, driver_id, linked_at
```

Task #37 will add an email adapter. Task #35 does not install an email library or send messages.

Run all backend tests with:

```powershell
npm test
```

## Parent Invitation Email — Task #37 Phase 1

The backend uses Nodemailer with an SMTP transport. Development configuration targets Mailtrap Email Sandbox, which
captures messages in a virtual inbox. A `sandbox-accepted` API result means only that Mailtrap's SMTP server accepted
the message; it does **not** mean a real recipient received or opened an email.

The current development acceptance URL is only a placeholder:

```text
http://localhost:3001/accept-parent-invitation
```

No acceptance page exists yet, and Phase 1 does not modify `DriverSafetyApp/`. The raw invitation token is appended to
the email link in memory, while MySQL continues to store only its SHA-256 hash. The raw token is never returned by the
API or written to application logs.

Copy the following keys from `.env.example` into the untracked `.env` file. Get `SMTP_USER` and `SMTP_PASSWORD` from
Mailtrap's Email Testing > Sandboxes > your sandbox > Integration > SMTP page. Never copy real values into README,
`.env.example`, source files, screenshots, or commits.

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

Before the first live sandbox test, the restricted application account still needs separately approved column-level
permissions. Phase 1 has not executed these statements:

```sql
GRANT SELECT (`sent_at`),
      UPDATE (`token_hash`, `expires_at`, `sent_at`)
ON `driver_monitoring_dev`.`parentinvitations`
TO 'vehicle_link_app'@'localhost';
```

`sent_at` is updated only after Mailtrap includes the intended address in Nodemailer's `accepted` result. If SMTP
rejects the message or throws an error, the Pending record remains with `sent_at = NULL`. Repeating the same request
then rotates the hash and expiry on that unsent row, invalidating the earlier raw token before another attempt. A
Pending invitation with a non-NULL `sent_at` returns 409 instead of sending a duplicate.

If SMTP accepts a message but the subsequent `sent_at` update fails, the API returns 503 and reports that delivery
state is uncertain. It does not claim successful delivery. No database schema change is required for this phase.
