# AB#64 local application account and access

For MySQL 8.0.46 and MySQL 8.4, using the five canonical AB#63 tables.
All statements are manually reviewed/executed in Workbench. No script is run by
Node.js. Never run every SQL file recursively. Stop on the first error.

## Fresh installation

1. Follow `../INITIALIZATION.md`: run `init/001-core-tables.sql`, then
   `init/002-parent-invitations.sql` and review all five table definitions.
2. As local administrator, open `001-create-local-app-user.sql`. Execute its
   account lookup alone. Only if no row is returned, execute CREATE USER alone.
   MySQL generates the password locally; copy it privately to the ignored local
   backend/.env or a credential store. Do not save/export the result grid. There
   is no password literal in the repository. If a developer must choose their own
   password, use Workbench Users and Privileges locally instead; never edit the
   tracked SQL to contain it. Do not change authentication plugins for convenience.
3. Run `002-current-features.sql` as administrator. Review before/after SHOW GRANTS.
4. Optionally run `003-future-auth.sql` only when preparing login. Registration is in 002.
5. Optional fictional seed is run as administrator, not the application account.
6. Reconnect the backend after grants; existing pooled sessions can retain privilege
   state. See ../verification/RESULTS.md for outstanding live API/Mailtrap checks.

Do not copy an environment file over an existing one. Required connection settings
are DB_NAME=driver_monitoring_dev, DB_USER=vehicle_link_app and local host/port.
DB_PASSWORD is locally supplied; SMTP configuration is separate and receives no
MySQL privileges. Never use root as the backend account.

## Existing database/account

Follow `../migrations/UPGRADE.md` to inspect table structure and case first. Do not
run initialization or seed scripts to repair privileges. Run SHOW GRANTS as admin,
then run only `002-current-features.sql`, and optionally `003-future-auth.sql`.
Skip 001 for an existing account: no reset, ALTER USER, replacement or revoke is
needed. If the account is missing, create it using the fresh-account procedure.
The GRANT scripts add missing privileges and can be rerun. They do not remove
pre-existing excessive grants; report any such grants for separate review.

## Exact current-feature matrix

| Table | SELECT columns | INSERT columns | UPDATE columns |
| --- | --- | --- | --- |
| users | user_id, role, email | full_name, email, password_hash, role | user_id |
| vehicles | vehicle_id | none | none |
| drivervehicles | link_id, driver_id, vehicle_id, unlinked_at | driver_id, vehicle_id | unlinked_at |
| parentdriverlinks | parent_driver_link_id, parent_id, driver_id | parent_id, driver_id | none |
| parentinvitations | invitation_id, driver_id, parent_email, status, sent_at, token_hash, expires_at, accepted_at | driver_id, parent_email, token_hash, status, consent_given_at, expires_at | token_hash, expires_at, sent_at, status, accepted_at |

Derived from backend/registration.js, vehicle-links.js, parent-invitation-repository.js,
verify-vehicle-link.js and diagnose-db.js, including predicates and locking reads.
UPDATE(user_id) preserves the legacy locking compatibility grant. It is a real
column update privilege, not a lock-only capability; the current APIs do not write
that column. Existing FKs further restrict changes to referenced IDs.

Optional authentication grants add SELECT(full_name, password_hash, created_at)
and repeat the existing registration INSERT grants. Existing user read privileges
are repeated explicitly. Default created_at and generated user_id need no INSERT
grant. No profile-update permission is added. Authentication must use explicit
column lists, secure application-generated hashes and exact Driver/Parent roles.

No table/global grants, ALL PRIVILEGES, DELETE, schema DDL or GRANT OPTION are
assigned to the application. CREATE USER is administrator provisioning only.
No extra privileges are needed for BEGIN/COMMIT/ROLLBACK. No FLUSH PRIVILEGES is
needed after supported account/GRANT statements. Invitation acceptance grants are
included; login password-hash reads remain optional.

## Verification (run manually; not executed by AB#64)

As administrator:

```sql
SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
```

In a NEW Workbench connection authenticated as the application account, using the
same host/port/transport as backend configuration:

```sql
SELECT VERSION(), USER(), CURRENT_USER(), DATABASE();
SHOW GRANTS FOR CURRENT_USER;
SELECT user_id, role, email FROM driver_monitoring_dev.users LIMIT 0;
SELECT vehicle_id FROM driver_monitoring_dev.vehicles LIMIT 0;
SELECT link_id, driver_id, vehicle_id, unlinked_at
FROM driver_monitoring_dev.drivervehicles LIMIT 0;
SELECT parent_driver_link_id, parent_id, driver_id
FROM driver_monitoring_dev.parentdriverlinks LIMIT 0;
SELECT invitation_id, driver_id, parent_email, status, sent_at
FROM driver_monitoring_dev.parentinvitations LIMIT 0;
```

CURRENT_USER() must resolve to vehicle_link_app@localhost. USER() shows the client
identity and may differ. Do not broaden the host to '%' to fix account matching;
inspect localhost/TCP resolution and server settings instead. Do not create a
second host account without an explicit deployment requirement.

SHOW GRANTS may include USAGE, which grants no operational privileges. Compare
column sets, not ordering/formatting. Inspect global/database/table grants and
roles too: column grants do not negate broader permissions already present.
If roles are assigned, also inspect their effective grants with the administrator.
The LIMIT 0 probes return no account/token data and verify reads only. They do
not validate write permissions, locking behavior, connectivity from Node, or SMTP.
Do not test denied DELETE/DROP by executing them on real tables. Use grants review
and, in AB#65, an isolated test instance for write/locking/API regression.

## Superseded files

The following now contain notices only, after checking grant coverage:

- database/app-user.sql -> 001 account procedure + 002 grants.
- database/034-parent-invitations-permissions.sql -> 002 grants.
- backend/unlink-permissions.sql -> 002 grants.
- database/registration-permissions.sql -> 002 grants, including Docker initialization.

This page's localhost instructions are for native installations. Docker uses the
existing `vehicle_link_app@%` account; see ../docker/README.md. Never apply the
localhost target unchanged to Docker or create a second app account to fix grants.

The former Task #37 grant snippets in backend/README.md are covered by 002 as well.
They are not a separate required step. Use this
folder as the canonical permissions source. No API, schema or credentials change.
