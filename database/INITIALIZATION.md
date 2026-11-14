# AB#63 database initialization contract

This is the SQL execution contract. Complete Windows onboarding and API checks
are in [backend/README.md](../backend/README.md).
All SQL is reviewed and executed manually in MySQL Workbench on MySQL 8.0.46 or MySQL 8.4.
Nothing is executed by Node.js or by these documentation files.

## Fresh Windows installation only

1. Connect to the intended local instance using a database administrator.
   Check `SELECT VERSION(), @@lower_case_table_names;` and
   `SHOW DATABASES LIKE 'driver_monitoring_dev';`.
   If the database exists, STOP and use [the upgrade strategy](migrations/UPGRADE.md).
   Do not delete it to make initialization succeed.
2. Open and run `init/001-core-tables.sql`. It creates the database and then
   `users`, `vehicles`, `drivervehicles`, in foreign-key dependency order.
3. Review its three `SHOW CREATE TABLE` results. Only after success, run
   `init/002-parent-invitations.sql`. It creates `parentdriverlinks` then
   `parentinvitations`; both reference the existing `users` table.
4. Review both resulting definitions. Confirm exactly the five expected business
   tables and compare fields, keys, generated columns and checks with the scripts.
5. Optionally run `seeds/001-local-demo.sql` as administrator, following its
   transaction/error instructions. Expect one fictional Driver, one Parent and
   one Vehicle on a fresh database. Use the returned IDs, never assumed IDs.
6. Follow [permissions/README.md](permissions/README.md): create a missing local
   account with `permissions/001-create-local-app-user.sql` (lookup and CREATE
   separately), then run `permissions/002-current-features.sql`. Existing accounts
   skip creation. Optionally apply `permissions/003-future-auth.sql`.
7. Verify SHOW GRANTS using a new application connection. Follow the backend
   README and verification/RESULTS.md for tests. The application account cannot run seeds.

Configure Workbench to stop script execution on errors. A failed CREATE is a stop
condition, not permission to continue. DDL can commit independently; wrapping an
installation in a transaction does not make it atomic. If installation partially
fails, inspect existing objects and prepare a targeted recovery; do not rerun the
whole initialization or delete objects automatically.

## Canonical files and compatibility

| Superseded entry point | Canonical replacement |
| --- | --- |
| `schema.sql` | `init/001-core-tables.sql` |
| `034-parent-invitations.sql` | `init/002-parent-invitations.sql` |
| `seed.sql` | `seeds/001-local-demo.sql` |

The old paths contain non-executing notices, avoiding two copies of the DDL.
Historical definitions remain in Git history. New installations use lowercase
table names matching current backend SQL. No existing tables are renamed.
Existing column definitions, primary/foreign keys, index names, unique keys,
generated expressions, checks and referential actions are preserved.

`app-user.sql`, `034-parent-invitations-permissions.sql` and
`../backend/unlink-permissions.sql` are superseded, non-executing notices.
[permissions/README.md](permissions/README.md) is the canonical account/grant
procedure. Its current-feature script includes the Task #37 grants formerly
available only in backend/README.md. Do not run both old and new entry points.

Keep credentials exclusively in the developer's ignored local `backend/.env`.
Do not overwrite an existing environment file. No credentials, working login
passwords or invitation tokens belong in SQL or documentation.

## Backend invariants retained

- `Driver` and `Parent` are exact role strings; no new role constraint is added.
- `user_id`, `vehicle_id` and association IDs retain their existing types.
- `drivervehicles.unlinked_at IS NULL` means active. Unlink updates the row;
  historical associations remain. All writers retain Driver-first locking.
- Active-pair uniqueness is still application-enforced. No unconditional unique
  driver/vehicle pair constraint is introduced.
- Invitation status strings, token digest format and Pending-email generated
  uniqueness remain unchanged. Seed data does not create links or invitations.
- The fictional accounts cannot authenticate. Registration/login APIs and their
  permissions are not implemented here.

Static review is not MySQL execution or proof of live database compatibility.
Live acceptance still requires an approved separate disposable test instance;
see verification/RESULTS.md for completed checks and the manual checklist.

## Phase 2 addition

Fresh Docker installations run migrations/001-phase2-erd.sql between the two
baseline init scripts and app-account provisioning, producing nine business tables.
The original two baseline files remain unchanged. Existing five-table volumes use
migrations/UPGRADE.md and the Docker-only migration runner; do not replay these init
scripts. The earlier five-table descriptions above document the baseline, not the
full current installation. Future-schema.md records ERD alignment and API decisions.
