# AB#65 verification record and clean-install checklist

Recorded 2026-11-06. Repository branch: feature/database-setup.
This record concerns repository validation, not the existing development database.
No SQL was executed, no MySQL connection opened, no SMTP sent and no .env read.
No isolated environment has been provisioned.

## Completed checks

| Check | Result / evidence |
| --- | --- |
| Existing mock suite | 60 passed, 0 failed, 0 skipped, Node v26.13.0; exact package.json suite via run-mock-tests.cjs |
| Test isolation | Test-only preload disables dotenv config and blocks mysql2 pool/connection and Nodemailer transport creation; loopback HTTP tests are allowed |
| SQL/permission review | verify-static.cjs checks five lowercase tables, FK dependency order, grants against schema columns and current API/helper query requirements |
| Least privilege | Column SELECT/INSERT/UPDATE only; no application DDL, DELETE, global/table-wide grants or GRANT OPTION |
| Git credential protection | .env ignored and untracked; current tracked text-file pattern scan; no values printed |
| MySQL compatibility | Documentation/static review for 8.0.46 and 8.4; no engine execution |

Initial sandbox runs failed because child processes were blocked (EPERM). The mock
suite passed when execution was permitted outside that restriction. A static-scan
regex initially treated a newline after an empty example credential as a value;
it was corrected to horizontal whitespace. Such environment/checker failures are
not application regression failures.

Run safe checks from repository root after installing backend dependencies:

```powershell
node database/verification/verify-static.cjs
node database/verification/run-mock-tests.cjs
git diff --check
```

verify-static.cjs is a deliberately scoped checker for current single-table SQL,
not a MySQL parser or full query planner/privilege validator. Review it if query
forms change. The credential scan covers selected tracked text types and common
patterns, not every possible secret or Git history. Neither command loads .env.
Do not run the test preload in the real backend. Normal npm test imports db.js and
therefore loads .env; it was not used directly under the no-read restriction.
No npm ci was run here; already installed dependencies were used. Fresh dependency
installation remains a manual acceptance item.

## Proposed isolated test environment (not created)

Use a separate Windows VM, independent MySQL service/data directory and checkout,
with its own locally generated credentials and Mailtrap Sandbox inbox. Do not mount
or copy the existing development data directory or .env. Keep the expected database
name driver_monitoring_dev inside the VM. Approve/provision this environment first;
only then run the write tests in backend/README.md. Test 8.0.46 and 8.4 independently.
No destructive teardown commands are supplied.

## Manual acceptance checklist ? NOT RUN in this task

Record version, date, reviewer, result and sanitized evidence per environment.
User-reported success before AB#65 is useful context, not a fresh run of this revision.

- [ ] Clone clean checkout; record Git revision, Windows, Node/npm and MySQL versions.
- [ ] npm.cmd ci succeeds using committed backend lockfile; no credentials required in Git.
- [ ] Confirm isolated instance identity, port and absence of driver_monitoring_dev.
- [ ] Run core then invitation init; exactly five tables, expected SHOW CREATE TABLE results.
- [ ] Verify PKs, FK types/actions, indexes, enforced checks, generated Pending email and collation.
- [ ] Create absent account only; save generated password locally, no export/screenshot.
- [ ] Apply current grants; inspect admin and application SHOW GRANTS and CURRENT_USER.
- [ ] Apply current grants a second time; password and data remain unchanged.
- [ ] Optional auth grants: review exact columns; no API/session implementation assumed.
- [ ] Seed sequentially twice: two fictional accounts/one vehicle, unchanged IDs/values, no automatic links/invitations.
- [ ] Application read-only checks pass; no password or invitation digest output.
- [ ] Start backend; GET health returns 200 (not a DB connectivity certificate).
- [ ] Link returns 201; duplicate returns 409; Workbench confirms one active row.
- [ ] Unlink returns 200; repeated unlink 409; same row retained and timestamp unchanged.
- [ ] Re-link creates a new association; historical link remains.
- [ ] Invite returns 201/sandbox-accepted; Pending row, expiry and sent_at correct.
- [ ] Mailtrap intended inbox contains message; no link/token captured in evidence.
- [ ] Duplicate sent Pending invitation returns 409 without another Pending row.
- [ ] Controlled sandbox SMTP failure leaves unsent Pending; retry uses same ID and completes (isolated instance only).
- [ ] Inspect grants to verify no unwanted DDL/DELETE/GRANT OPTION or broader role grants; do not test destructive denial on real tables.
- [ ] Existing-database path tested on a separate populated fixture: no fresh init, no account/password reset, unchanged records/relations.
- [ ] Run the same checks on MySQL 8.0.46 and MySQL 8.4.

## Remaining limitations

Live persistence, runtime privilege behavior, SMTP delivery, fresh npm ci and both
MySQL version runs remain unverified. Active vehicle-link uniqueness and role
membership are still application conventions. Location consent, trip storage,
authentication and invitation acceptance remain future work. No Node version is
pinned; record the team-supported runtime after fresh-machine validation.
