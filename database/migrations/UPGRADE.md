# Existing database upgrade strategy

Do not execute `../init/` scripts against an existing populated database.
AB#63 changes repository organization and fresh-install naming; it requires no
incremental SQL for an existing five-table database matching the current model.
No migration version table, future feature tables or schema changes are introduced.

## Read-only inventory first

Run manually as an administrator on the intended local instance:

```sql
SELECT VERSION(), @@lower_case_table_names, @@session.time_zone;
SELECT TABLE_NAME, ENGINE, TABLE_COLLATION
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'driver_monitoring_dev'
ORDER BY TABLE_NAME;
SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE,
       COLUMN_DEFAULT, EXTRA, GENERATION_EXPRESSION
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'driver_monitoring_dev'
ORDER BY TABLE_NAME, ORDINAL_POSITION;
SHOW GRANTS FOR 'vehicle_link_app'@'localhost';
```

Use the exact names returned above in `SHOW CREATE TABLE` for each table. Compare
with both canonical init files: all fields, keys, checks, generated expressions,
engine, collations and foreign-key actions. Record findings per developer; IDs and
row contents need not be identical between developers.

## Decide based on findings

- All five definitions match and existing APIs work: no schema migration needed.
  Keep existing data, credentials, grants and physical table names.
- Mixed-case legacy names resolve on the instance: preserve them. Lowercase is
  the new-install convention, not a mandatory existing-database rename.
- Case-sensitive names do not resolve, duplicate case variants exist, or types,
  constraints or columns differ: STOP. Document the exact drift and prepare a
  separately reviewed targeted migration. Do not rename, merge or copy tables
  automatically, and do not change `lower_case_table_names` on an existing server.
- An invitation table is missing: prepare a targeted additive migration containing
  only the missing approved definition after checking the actual user-table name
  and FK type. Do not use the fresh-install scripts as an upgrade shortcut.
- Permissions differ: follow `../permissions/README.md` and apply the additive
  `002-current-features.sql`. Optional future auth is separate. Do not reset
  accounts or run account creation on an existing account.

## Rules for subsequent incremental migrations

Use ordered, immutable SQL files with prerequisites and read-only preflight
queries. Record application and verification results per local instance. A future
migration ledger needs its own approval; none is silently added here.

Before DDL, obtain a local backup and inspect incoming foreign keys and relevant
grants. Preserve IDs and records. Add fields as nullable when historical values
are unknown; never fabricate a backfill. Audit invalid roles or duplicate active
links before tightening constraints. If conflicts exist, stop for review instead
of deleting or overwriting them. Never disable FK checking as a repair strategy.

MySQL DDL may implicitly commit and wait for metadata locks. Define recovery for
partial execution; do not promise transactional rollback or destructive down
migrations. Verify resulting SHOW CREATE TABLE output and record counts/relations
before and after approved changes, then regress existing APIs in AB#65.

Potential future changes such as `updated_at`, role checks or active-link generated
uniqueness are not required for AB#63 and are not included without a data audit.

## V001: Phase 2 ERD upgrade (nine tables)

The Phase 2 report page 19 is now implemented by `001-phase2-erd.sql`, adding only
trips, tripdata, drivingscores and consentrecords plus five NFR-4 triggers. Previous
future-schema candidate names are superseded. No existing table/data/grant changes.

From the repository root, with Docker running and backend dependencies installed:

```text
node database/docker/migrate.cjs
node database/docker/migrate.cjs --apply
node database/verification/phase2-erd.test.cjs
```

First command is read-only preview. Inspect the migration and back up your existing
Docker data privately before --apply. The runner requires the existing local app
credentials, forces TCP 127.0.0.1:3307, and matches server UUID against the named
Docker container before admin DDL through its socket. No Windows 3306 connection.
Root secret stays inside the container. No account/password/environment changes.

The versioned SQL file is shared with fresh initialization. Repeat --apply verifies
a complete V001 schema and does nothing. Missing baseline, incompatible FK types,
partial V001 or structural drift stop rather than silently succeeding. Do not run
raw SQL on a partially applied database. DDL is not transactional; review metadata
and prepare a forward-only repair for missing objects if interrupted. Never delete
existing objects/records, reset counters, disable FKs or destroy a volume.

The test creates only fictional rows inside one transaction and rolls them all back;
auto-increment counters may advance. It compares all nine tables' data before/after.
Run tests without other writers so this comparison is meaningful. No future feature
app grants are added; admin-only schema verification complements the existing
restricted-account healthcheck. Future APIs need reviewed column grants and the
contracts documented in ../future-schema.md.
