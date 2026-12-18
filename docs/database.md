# Database selection, compatibility and recovery

Use Node 24. Run backend commands from `backend/`. Use synthetic data only. No cloud account is needed to run the local tests. The application does not copy data between providers during startup.

## Select a database

- Local SQLite uses `DB_PATH` or `./database/healthcare.sqlite`. Leave `DATABASE_URL` unset, including in the shell. A blank URL is invalid. Use a fresh, separate path per local chain and demonstration. Never point tests at a personal database.
- A PostgreSQL URL takes precedence over the local path. Set it only on the backend. With `NODE_ENV=production`, `RENDER=true` or `DB_PROVIDER=postgres`, a missing URL stops startup. Invalid settings, connection failure and certificate errors cannot switch the application to SQLite.
- The server and CLI initialize the schema on first use. Run `npm run db -- migrate` to apply pending versions and list their numbers deliberately. This command writes to the selected database. Back up first. Run it only on a new database or an approved working copy. An existing Phase 4 database receives the version ledger on first use.
- Keep `MASTER_ENCRYPTION_KEY` and any required `LEGACY_MASTER_ENCRYPTION_KEY` in a private secret store. Keep an independent copy of the original keys. The development file `.local-master.key` is local to that installation. Never generate a replacement to recover existing records. Database backups include wrapped keys and confidential metadata. Store backups encrypted and restrict access.

## Neon Free preparation

Check the [Neon pricing table](https://neon.com/pricing) and the dashboard before activation. At review, Free included 100 CU-hours per project per month, 1 GB database storage per project (20 GB account total), 5 GB public egress per project per month, a six-hour history window capped at 1 GB, and automatic suspension after five idle minutes. Quotas and restoration features can change. At 0.25 CU, 100 CU-hours covers about 400 active hours. Continuous operation for 30 days would require about 180 CU-hours. Avoid keep-alive jobs and pause usage before limits. No uptime or three-month retention guarantee follows from the plan.

1. At the external integration stage, select only Free with no billing, add-ons, paid snapshots or upgrades. Use an isolated, empty project with synthetic data. Stop if payment is required.
2. From the [Neon connection dialog](https://neon.com/docs/connect/connect-from-any-app), use the pooled URL for the API and a direct URL for schema setup, copying and PostgreSQL tools. Use a dedicated database owner for setup and limit other roles' access. The application runs version checks at startup and needs permission for its schema initialization. Keep untrusted roles out of the schema and search path.
3. Configure the backend secret `DATABASE_URL` with the provider URL, including `sslmode=require`. Keep certificate verification enabled. Use URL-encoded credentials. The adapter passes only parsed connection fields, verifies the server certificate and hostname, and enables channel binding when supported. Plaintext requires an explicit `sslmode=disable` on local loopback in development or tests.
4. Set production and encryption settings and use persistent remote storage. Never put database credentials in Vite variables. The database does not contain the IPFS payloads. Restore provider settings, chain history and keys separately. Public hosting and testnet setup remain separate tasks.
5. Before any hosted use, repeat synthetic login, consent, revocation, storage, restart, cold wake and restore checks on the actual service. Local PostgreSQL results do not establish Neon connectivity, quota, pooling or wake latency.

## SQL audit and migration model

Phase 4 contained 89 prepared statement call sites in routes and services. The database module also contained schema DDL, compatibility backfills, test resets and SQLite-specific pragmas. The Hardhat harness read SQLite directly for independent checks. The PostgreSQL harness uses the same assertions against an isolated PostgreSQL database.

| Area | Compatibility handling |
| --- | --- |
| Users, doctor IDs, wallet addresses | Text IDs and partial unique expression indexes for case-insensitive identity. Duplicate legacy identities abort migration. Missing doctor IDs are backfilled. |
| Sessions and reset tokens | Unique token hashes, text timestamps, integer state flags and cascading user references. Login counters, bootstrap checks and token replacement are transactional. |
| Records, public keys and encrypted private keys | Preserve key envelopes and record ownership. Account deletion removes both key rows and permissions atomically with cascading records and sessions. |
| Access and audit | Pair uniqueness, lowercased lookups, conflict upserts, joins and audit metadata. Mock reads use persisted consent without a stale process cache. |
| Chain operations | Unique transaction hash, partial unique index for unresolved consent, canonical ownership checks and atomic publication. Pending operations sort by start block and ID. |
| Storage uploads | Provider-specific insertion trigger marks confirmed CIDs. UTC cutoff bound as a parameter. The orphan review never deletes objects. |
| Drivers | Native SQLite with WAL, foreign keys and a five-second busy timeout. PostgreSQL uses positional binds, normalized row counts, UTC storage timestamps and transaction-scoped advisory locking. |

Version 1 uses shared DDL and separate trigger definitions. SQLite-only inspection can add known legacy columns. Version checks, DDL and backfills run in one transaction. Errors roll back and stay visible. Unknown or non-contiguous versions stop startup. Append future versions in `src/database/migrate.js`. Do not edit an applied migration to upgrade a live database.

To preserve synchronous service contracts the PostgreSQL worker owns a pool of one connection per API process. The caller waits for each SQL result. Connection, query, idle pool and worker wait limits are 10, 15, 20 and 30 seconds respectively. Explicit transactions pin the same connection and use a five-second lock timeout, 12-second statement timeout and 30-second idle-in-transaction timeout. Writes are never replayed automatically. After a disconnect during commit, inspect persisted state and the transaction journal before retrying. This design targets low-volume demonstrations. Remote latency blocks other requests in that API process. Key verification and copy verification also read rows into memory. Measure throughput before scaling.

## Backup, optional copy and restore

1. Pause writes and retain the previous release. Use an existing private directory outside Git. Run `npm run db -- backup /path/to/source.sqlite /private/backups`. The native SQLite backup API includes committed WAL data, creates a new restricted subdirectory and verifies SQLite integrity and foreign keys. Preserve the original. For recovery, copy the snapshot into a new directory, set `DB_PATH` to that copy and unset `DATABASE_URL` in local development. Never mix old WAL sidecars with restored files.
2. To inventory an approved Phase 4 or version 1 snapshot, run `npm run db -- copy /private/path/snapshot.sqlite`. This opens the source read-only and reports counts. It never opens a destination. Never transfer real patient data in a demonstration.
3. Only after explicit approval to copy, set the separate secret `MIGRATION_DATABASE_URL` to a new empty PostgreSQL database using a direct connection. Supply the original master key and any prior key in the environment. Run `npm run db -- copy /private/path/snapshot.sqlite --apply`. No ordinary API URL is used as an implicit target. The tool refuses a nonempty schema, verifies key envelopes, inserts all ten tables, compares per-row hashes independent of column order and checks keys again before commit. No merge, overwrite or deletion is supported. A failure rolls back the destination transaction. Check target state before retrying a connection loss. Remove the migration secret afterward.
4. For PostgreSQL backups use the matching or newer PostgreSQL CLI and a private libpq service file with direct connection settings, `sslmode=verify-full`, trusted CA and a protected password file. With a restrictive umask, run `pg_dump --dbname=service=health_source --format=custom --file=/private/new.dump` using a fresh name. Restore into a separate empty database with `pg_restore --dbname=service=health_restore --single-transaction --no-owner --no-acl /private/new.dump`. Never use clean or drop options. Verify schema version, counts, session expiration, permissions, journal status and synthetic decryption before switching traffic.
5. Do not run both copies as writers. Preserve a consistent backup and keep access to the original encryption keys, encrypted objects and blockchain. For rollback before any new writes, reconnect to a verified copy of the previous snapshot and restore the matching application version. After new writes, freeze both sides and reconcile all changes first. Phase 4 cannot read PostgreSQL directly. Reverting code alone does not reverse a migration or blockchain events.

## Repeat tests on isolated data

Install dependencies with `npm ci` separately in backend, frontend and blockchain. In blockchain run `npx hardhat compile` and `node scripts/contractSpec.js`. In backend run `npm test`, `npm run test:storage`, `node src/tests/verifySqlitePersistence.js` and `node src/tests/verifyAccessScopingAndAdmin.js`.

Use a disposable local PostgreSQL server with loopback SCRAM authentication and a temporary role allowed to create databases. Set `PG_TEST_ADMIN` privately to its loopback maintenance URL at `127.0.0.1` with database name `postgres`. Use only test credentials. Include `sslmode=disable` only for an isolated local server without TLS. Put `pg_dump` and `pg_restore` on PATH.

- `npm run test:db` runs SQLite, concurrency, migration, copy and restore tests. PostgreSQL groups are reported skipped without the local test setting.
- `npm run test:pg` runs the original suites, security, storage, role checks, restart and Hardhat workflows on separate generated databases. Each fixture removes only the random database it created. Set `INTEGRATION_KUBO=true` with an offline Kubo daemon to include real Kubo.
- Run the Solidity suite and SQLite integration variants as described in the README. The Pinata simulator never needs a live token. Do not use Neon or a personal database for destructive test fixtures.
