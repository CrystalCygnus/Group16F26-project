# MySQL 8.4 in Docker Desktop on Windows

Only MySQL runs in Docker. Node/Express and Expo stay on Windows. This is a new,
independent MySQL instance; the native Windows MySQL service/data/port 3306 are not
mounted, renamed, stopped or migrated. No existing database is imported.
Run all commands below yourself after review, from the repository root.

## First startup

Prerequisites: Docker Desktop running Linux containers/WSL2, Docker Compose, Git,
and host Node/npm. Workbench is optional for inspection. Keep the same project
name/check-out location for repeated use of the same named volume.

1. Create config only if absent:

```powershell
if (-not (Test-Path -LiteralPath .env.docker)) {
    Copy-Item -LiteralPath .env.docker.example -Destination .env.docker
}
```

2. Create independent local secrets without printing them. This example generates
   two different 64-character hex passwords. Existing files are never overwritten:

```powershell
New-Item -ItemType Directory -Force -Path .docker/secrets | Out-Null
foreach ($secretName in @('mysql-root-password.txt', 'mysql-app-password.txt')) {
    $secretPath = Join-Path '.docker/secrets' $secretName
    if (-not (Test-Path -LiteralPath $secretPath)) {
        $secretBytes = New-Object byte[] 32
        $secretRng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $secretRng.GetBytes($secretBytes) } finally { $secretRng.Dispose() }
        $secretText = [BitConverter]::ToString($secretBytes).Replace('-', '').ToLowerInvariant()
        [System.IO.File]::WriteAllText((Join-Path (Get-Location).Path $secretPath), $secretText,
            [System.Text.Encoding]::ASCII)
        Remove-Variable secretText, secretBytes
    }
}
```

The ignored .env.docker contains paths and DOCKER_DEMO_SEED, not passwords.
The ignored .docker/secrets files contain the passwords. Supply one ASCII
password per file, no BOM/CR/NUL or internal newlines. The app initializer accepts
nonempty printable ASCII and optional trailing LF, preserving existing passwords;
32-128 alphanumeric characters are recommended when generating new passwords. Do not reuse
native-MySQL credentials. Local Compose secrets are file mounts, not encrypted
storage: protect your Windows account and file access. Do not print/copy files
into logs, screenshots or tracked SQL. Do not generate root passwords in logs.

3. Optional: set `DOCKER_DEMO_SEED=1` in .env.docker BEFORE first startup. Default 0
   creates no demo rows. The canonical seed adds one fictional Driver, Parent and
   Vehicle without fixed IDs, links, invitations or usable login passwords.
4. Start (these commands were not executed during implementation):

```powershell
docker compose --env-file .env.docker config --quiet
docker compose --env-file .env.docker up -d --wait --wait-timeout 240
docker compose --env-file .env.docker ps
```

Initialization order on an empty named volume:

1. Canonical database/init/001-core-tables.sql creates the database and core tables.
2. Canonical database/init/002-parent-invitations.sql creates both invitation tables.
3. database/docker/003-configure-app.sh creates the Docker application account,
   transforms only the canonical current-feature grant account host, applies those
   column grants, then optionally applies the canonical demo seed.

MYSQL_DATABASE and MYSQL_USER are intentionally not supplied to the image: the
first would duplicate canonical CREATE DATABASE, while the latter's automatic
provisioning can grant broader database privileges than this app needs.
The script supports both executable and sourced init hooks on Windows mounts.
.gitattributes preserves LF line endings. Do not add all legacy SQL to initdb.d.
The TCP health check authenticates as the application account and checks reads on
all five tables; it is more than a server ping, but does not prove write privileges
or SMTP delivery. The temporary socket-only initialization server cannot pass it.

## Connect host backend without modifying backend/.env

Use a NEW PowerShell terminal at the repository root. Environment overrides take
precedence over dotenv. Existing SMTP config in backend/.env remains available.

```powershell
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '3307'
$env:DB_NAME = 'driver_monitoring_dev'
$env:DB_USER = 'vehicle_link_app'
# Default secret path from .env.docker.example; adjust privately if customized.
$env:DB_PASSWORD = [System.IO.File]::ReadAllText(
    (Join-Path (Get-Location).Path '.docker/secrets/mysql-app-password.txt')).TrimEnd("`r", "`n")
Set-Location backend
npm.cmd ci
npm.cmd test
npm.cmd start
```

Keep that terminal's overrides while using Docker. Stop Node and close the terminal
to discard them before returning to native MySQL. Do not output DB_PASSWORD or run
environment dumps. No changes to backend/.env are necessary. Host port 3307 maps to
container 3306; host processes use 127.0.0.1, not the Compose service name mysql.
Mailtrap/Expo setup is unchanged; no SMTP or Node/Expo containers are created.

## Account host and verification

Native setup uses vehicle_link_app@localhost. Docker Desktop forwards Windows TCP
traffic through a gateway/NAT address; a localhost-only account is not appropriate
for that path. This isolated container instead creates vehicle_link_app@'%'. The
published port is limited to host loopback, not 0.0.0.0. Other containers attached to
the same network could still reach MySQL, so retain the strong application password
and do not attach untrusted services. '%' is not a recommendation for native MySQL.
MYSQL_ROOT_HOST=localhost prevents the image creating a remote root@'%' account.
Root administration uses the container socket with an interactive password prompt:

```powershell
docker compose --env-file .env.docker exec mysql mysql -uroot -p
```

Enter the container root password privately; never put it after -p in commands.
Workbench host connection: Standard TCP/IP, 127.0.0.1, port 3307,
vehicle_link_app, private app password. Root is not a host connection account.

In the application Workbench connection, manually run:

```sql
SELECT VERSION(), USER(), CURRENT_USER();
SHOW GRANTS FOR CURRENT_USER;
SELECT user_id, role, email FROM driver_monitoring_dev.users LIMIT 0;
```

Expect MySQL 8.4 and CURRENT_USER() = vehicle_link_app@% for the host connection.
Use database/verification/001-read-only-checks.sql selectively: its native admin
SHOW GRANTS refers to localhost, so for this container use instead:

```sql
SHOW GRANTS FOR 'vehicle_link_app'@'%';
```

Current feature column grants are exactly those in
../permissions/002-current-features.sql, including sent_at reads and digest/expiry
retry updates. No DELETE, DDL, broad database grants or GRANT OPTION go to the app.
UPDATE(user_id) remains the existing locking compatibility grant, not a lock-only
permission. Future-auth grants are not automatically applied.

After confirming the target is Docker/3307, follow backend/README.md manual API
checks: health 200, link 201/duplicate 409, unlink 200/repeat 409, invitation
201/sandbox-accepted. Inspect returned IDs in this container, not native MySQL.
Verify Mailtrap inbox and sent_at without exporting invitation links or hashes.
All these live tests remain NOT RUN for this Docker implementation.

## Persistence, optional seed and existing volumes

The Compose-managed named volume driver-safety-db_mysql_data stores /var/lib/mysql.
`docker compose --env-file .env.docker stop` stops MySQL; `up -d --wait` restarts it.
`docker compose --env-file .env.docker down` removes containers/network but retains
the named volume. Never add a volume-removal flag or prune volumes to fix an error.
Do not mount an existing native MySQL directory into this container.

Official init hooks run only for a new data directory. Changing SQL, password
files or DOCKER_DEMO_SEED after initialization does not migrate tables, rotate
accounts or reapply grants. A different secret file can make health/auth fail;
restore the matching local secret rather than resetting accounts. Preserve secrets
with the volume. Review existing populated container databases using UPGRADE.md.

To add optional demo data later, inspect existing records, connect as root using
the interactive socket command above, then manually run:

```sql
SOURCE /opt/driver-safety/local-demo.sql;
```

Run sequentially; do not continue after an INSERT error. Seed skips existing
matches and does not repair them. This is optional and writes this container only.
Native account-creation/permissions scripts must NOT be run unchanged in Docker:
the localhost account would not represent the Windows connection. For later grant
updates, review the canonical script and change only the account host to '%' in
an untracked local copy, apply as container admin, then reconnect. Do not create a
second competing localhost app account or grant ALL as a shortcut.

## Troubleshooting

| Symptom | Safe action |
| --- | --- |
| Port 3307 already allocated | Inspect the host listener; do not stop native MySQL/3306. Resolve the separate conflict before starting. |
| Missing .env.docker/secret file | Create ignored files using the instructions; confirm paths and ASCII format. Do not commit them. |
| App health/auth fails after editing secrets | Existing volumes retain old passwords. Restore matching secret files; do not remove volumes or reset passwords blindly. |
| First-start failure / restarting | Review `docker compose --env-file .env.docker logs --tail 100 mysql` privately. A partial init is not automatically replayed. Stop and inspect/plan targeted repair; preserve volume. |
| CRLF / shell syntax error | Ensure database/docker/*.sh is LF per .gitattributes; do not normalize credentials or backend/.env. |
| Access denied from Windows | Confirm 3307, app user/password and CURRENT_USER; do not use native localhost grants or remote root. |
| Missing column privileges | Compare canonical current grants to actual Docker '%' account; reconnect after reviewed additive grants. |
| Seed switch has no effect | It applies only to new volumes; use the explicit optional manual seed procedure. |
| Health green but invite fails | Check host SMTP/Sandbox configuration and actual write grants separately; health checks reads only. |
| No tables after partial startup | Init only runs once; do not repeatedly run CREATE or delete data. Inspect retained volume and plan recovery. |

mysql:8.4 follows patch releases; pin an approved image digest later if exact binary
reproducibility is required. No image pull, Compose validation, container startup,
SQL execution, host-DB change or API test was performed during implementation.

References: [official MySQL image](https://hub.docker.com/_/mysql),
[image entrypoint](https://github.com/docker-library/mysql/blob/master/8.4/docker-entrypoint.sh),
[Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/).

## Recovery: five tables exist but app account is missing (1130)

Confirmed failure pattern: first startup created all five tables, then the old
initializer rejected a locally supplied password shorter than its imposed 32-char
minimum. The entrypoint exited before CREATE USER. On restart MySQL found an
initialized volume and skipped init hooks, leaving no application account. TCP
health checks then fail with 1130. This is not repaired by switching to root/socket
health checks or recreating a container. Never delete the volume.

The corrected initializer preserves the supplied printable ASCII password and
supports a narrowly scoped recovery. First perform read-only preflight:

```powershell
docker compose --env-file .env.docker exec mysql bash /docker-entrypoint-initdb.d/003-configure-app.sh --check-only
```

Expect five tables and zero app accounts for this recovery. Before proceeding,
obtain approval to CREATE the missing vehicle_link_app@'%' using the already
mounted secret and apply the five canonical column grants. No password reset,
DROP, schema reinitialization, data update or seed is involved. After approval:

```powershell
docker compose --env-file .env.docker exec mysql bash /docker-entrypoint-initdb.d/003-configure-app.sh --repair-missing-app-account
```

The recovery refuses to write if any vehicle_link_app account already exists at
any host. If CREATE succeeds but a later GRANT fails, do not rerun blindly: inspect
SHOW GRANTS and plan only the missing additive grants. Check health after at least
one healthcheck interval with `docker compose --env-file .env.docker ps`, then test
the host application connection at 127.0.0.1:3307 and all five LIMIT 0 queries.
The script is bind mounted, so file corrections are visible without recreation;
account repair still requires explicit execution and approval on existing volumes.

## Integration verification record

See [INTEGRATION-RESULTS.md](INTEGRATION-RESULTS.md) for the actual Docker tests.
Link/unlink and Sandbox invitation persistence passed with current column grants.
A Windows-local versus container-UTC mismatch was confirmed: application-written
invitation times are offset and actual expiry was 19 rather than 24 hours. Treat
UTC client/session alignment as an outstanding compatibility fix; health alone
cannot verify time correctness. Existing records were not rewritten.

### UTC fix verified

The previously reported time-zone mismatch is fixed in the backend pool; see
[backend UTC contract](../../backend/UTC.md). New Docker invitation #2 was verified
at exactly 86400 seconds from creation to expiry, with Mailtrap acceptance. All
66 automated tests pass. The older integration record below/linked above remains
historical evidence; old invitation #1 is intentionally unchanged. Restart any
running host backend to use the corrected Date conversion and UTC sessions.

## Registration permissions on Windows and macOS Docker

The canonical current-feature grants now include only
`INSERT(full_name,email,password_hash,role)` on users for registration. IDs and
created_at use database defaults; password SELECT and profile UPDATE are not needed.
The old registration-permissions.sql is a non-executing compatibility notice.
Fresh empty-volume initialization already reads the canonical bind-mounted grant
file and translates localhost to `%`, so no second initialization SQL is needed.
This path is the same on Windows and macOS Docker Desktop Linux containers.

For an EXISTING volume, do not rerun account creation or init DDL. Use the container
administrator command below (identical in PowerShell and macOS Terminal), enter the
existing root password privately, and inspect identity/grants before applying:

```text
docker compose --env-file .env.docker exec mysql mysql -uroot -p driver_monitoring_dev
```

```sql
SELECT VERSION(), @@server_uuid, DATABASE();
SHOW GRANTS FOR 'vehicle_link_app'@'%';
GRANT INSERT (full_name, email, password_hash, role)
ON driver_monitoring_dev.users TO 'vehicle_link_app'@'%';
SHOW GRANTS FOR 'vehicle_link_app'@'%';
```

The socket belongs to the selected Docker container, never the Windows server.
Host backend/Workbench connections must use 127.0.0.1:3307 and match this server
UUID. Reconnect the backend after the grant. This additive GRANT is repeatable;
it neither replaces existing privileges nor changes passwords or rows. Do not
apply optional future-auth grants merely to enable registration.

On macOS, use the same .env.docker paths and locally protected existing secret
files, and the same compose config/up/ps commands above. For a host backend shell,
use `export DB_HOST=127.0.0.1 DB_PORT=3307 DB_NAME=driver_monitoring_dev
DB_USER=vehicle_link_app` (on one line), obtain DB_PASSWORD privately from the local
app secret, then `cd backend && npm ci && npm test && npm start`. Do not overwrite
existing configuration or secrets. Windows uses the PowerShell instructions above.

Future Trip/GPS/Score migrations are design proposals only; see ../future-schema.md.
Existing volumes need a separate explicitly invoked migration runner, with version,
checksum, target preflight and postflight checks. Restarting/updating an image does
not apply new init SQL to populated volumes. Fresh installations should run the
same approved migration sequence after the five-table baseline, then apply grants.
No migration runner or new feature table is introduced by this permission fix.
Never delete/reset volumes, disable foreign keys, or replay baseline CREATE scripts
against populated databases. Keep scripts LF-encoded on both operating systems.

## Phase 2 ERD: fresh and existing Docker volumes

Fresh Windows/macOS installations now receive nine tables: compose mounts
migrations/001-phase2-erd.sql as 002-phase2-erd.sql after the two baseline scripts
and before 003-configure-app.sh. It is the same versioned SQL used for upgrades,
not a second maintained schema. The init hook requires the four new tables before
creating the application account; existing account-repair behavior is preserved.

For populated volumes, follow ../migrations/UPGRADE.md: preview with
`node database/docker/migrate.cjs`, review, then run with `--apply`. Do not delete or
recreate the volume or rerun baseline CREATE scripts. No need to restart/recreate
an existing container just to run this upgrade. Node and Docker CLI commands are
identical on Windows/macOS. The application still connects to 127.0.0.1:3307.

`node database/verification/phase2-erd.test.cjs` verifies all nine tables and runs
rollback-only relationship/NFR-4 tests. Existing app grants and restricted health
reads remain unchanged: no Trip/GPS/Score/Consent API exists yet to justify grants.
The prior proposal-only description above is historical; the four ERD names now
replace the three earlier candidate names. See ../future-schema.md for contracts.
