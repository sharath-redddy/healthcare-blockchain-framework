# Local performance report

**Scope** · Phase 7 application at `8824238` · synthetic fixtures · local services only

The largest tested API workload was **four simultaneous reads**. Median response time rose from 9.636 to 32.735 ms on SQLite and from 19.960 to 98.487 ms on PostgreSQL. Both returned the correct patient's ten records on every measured read. The single PostgreSQL connection and synchronous worker adapter serialize database work, so this compares application configurations, not database engines in isolation.

The first record cost **251,482 gas**, the highest measured contract operation. No public transactions were sent. These figures do not estimate mainnet fees, Arbitrum savings, hosted throughput or a maximum supported user count.

## Method

- [Raw measurements and environment](local.json) include 33 series. Each had three warm-up rounds, followed by 25 timed rounds using Node performance.now. Four-way HTTP results include 100 individual latencies per database. Median averages the middle pair for even counts. P95 is nearest rank, observation 24 of 25 or 95 of 100. Small samples make tail estimates sensitive to scheduling.
- Linux 6.18.64 x64, AMD EPYC 7763, container quota of two CPUs and 8 GiB RAM. Node 24.22.3, SQLite 3.54.1, PostgreSQL 17.12, Kubo 0.43.2, Hardhat 2.30.0, Solidity 0.8.24. The timestamp in the JSON comes from the runner clock.
- The method fixes workloads and rotates file sizes. It generates fresh synthetic bytes, keys and IVs. Correctness assertions run outside the timed calls where possible. Shared compute, garbage collection and warm caches can affect results. A preliminary fixed-order run showed size-order variability, so the published run interleaves the four sizes. Do not infer a size trend from sub-millisecond differences.

## Encrypted data

AES-256-GCM measures the application's buffer functions with a fresh key outside each timed pair. RSA-2048 OAEP with SHA-256 wraps a 32-byte key using one generated pair. Key-pair generation is excluded. Each round verifies the recovered bytes. The 5 MiB size is the default upload ceiling.

Offline Kubo receives a fresh encrypted 64 KiB document via loopback. The upload service includes mandatory retrieval and byte comparison. The second retrieval is a warm read. Decryption checks the full round trip. There is no Pinata traffic.

![Encryption, RSA and Kubo median and p95 in milliseconds](crypto.png)

## Database and authenticated API

Two synthetic patients have ten metadata rows each. SQL measures preparing and reading the indexed patient list ordered by upload time through the application adapters. SQLite uses a temporary file. PostgreSQL uses a fresh loopback database. The same-process HTTP client measures authenticated GET /api/records through JSON parsing. Each round runs one serial request and then four in parallel, two for each patient. The session setup is excluded. Every list is checked for ownership and wrapped-key exclusion. A cross-patient request must return HTTP 403.

![SQLite and PostgreSQL under serial and four-way load](database.png)

## Patient-owned contracts

Each round deploys a clean contract on the in-process Hardhat network, chain 31337. Deployment time is excluded. Registration, the patient's first record using a real local Kubo CID, a grant and a revocation each require a successful receipt from the expected signer. Gas is the receipt's gasUsed. Values were constant across the measured rounds.

![Gas per successful transaction](gas.png)

The timer starts before the contract call and ends at one auto-mined receipt. These times include local client overhead and exclude public propagation and settlement. Read calls check approved access, cross-patient denial and denial after revocation. The independent second patient's grant must survive the first patient's revocation.

![Hardhat confirmations and read-only access checks](chain.png)

## Reproduce locally

Use a disposable Linux checkout, Node 24, OpenSSL, matching PostgreSQL server and client binaries on PATH (including initdb), and Kubo 0.43.2. Run as a non-root user. Leave loopback ports 5001, 8080 and 56436 free. The wrappers create temporary data directories, bind to loopback, use offline Kubo and remove only their own fixtures. The benchmark replaces local.json on success. Run separately from tests and other workloads.

```sh
for package in backend blockchain frontend; do (cd "$package" && npm ci) || exit 1; done
(cd blockchain && npm run compile && node scripts/contractSpec.js)
bash scripts/with-postgres.sh bash scripts/with-kubo.sh node benchmarks/local.cjs
node benchmarks/check.cjs
python3 benchmarks/charts.py
```

Chart generation requires matplotlib 3.10.8. Regenerating charts updates the images. The written findings above describe the committed snapshot. For the full regression command substitute `bash scripts/regression.sh` for `node benchmarks/local.cjs`. Use a clean checkout because legacy tests write synthetic objects to the ignored mock folder. Frontend and browser commands are in the [workflow](../.github/workflows/blockchain-tests.yml).

## Future external measurements

No live data is included. Use only dedicated, disposable free projects after checking current quotas and authorization. Skip any service requiring payment. Never put secrets in Git, chat or command history. Set CONFIRM_FREE_DISPOSABLE to the target name for that invocation and inject any secrets privately. Run `node benchmarks/live.cjs TARGET` outside CI. Store the output separately from local.json.

| Target | Additional configuration | Probe |
|---|---|---|
| arbitrum | None | Verify chain 421614 and read block height five times from the public RPC. No signer or broadcasting. |
| render | BENCH_RENDER_ORIGIN, HTTPS onrender.com origin | Five public role-list reads. The first may include cold start. |
| neon | BENCH_NEON_URL, read-only disposable account | One verified TLS connection and five SELECT 1 queries. No schema access. |
| pinata | PINATA_FREE_PLAN_CONFIRMED=true, PINATA_JWT, PINATA_GATEWAY_URL and CONFIRM_ONE_PUBLIC_PIN=yes | One public encrypted synthetic 64 KiB upload with verification and five retrievals including decryption. Review the printed disposable object name privately and remove only that test pin from the provider dashboard. |

These are short connectivity and latency probes. With five observations p95 equals the maximum. They do not replicate the local workloads. Pinata writes consume quota and an interrupted upload may leave an object. The script never deletes provider data. CI runs only local tests and the live-probe lockout check. Simulated Pinata responses and simulated finality in regression tests are excluded from the measurements.
