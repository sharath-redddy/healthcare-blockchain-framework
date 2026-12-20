# Reviewer, viva and operations manual

## Before assessment

Open [Reviewer Demo](https://healthcare-academic-demo-79kr.onrender.com/reviewer.html) in a private tab. On a second device or tab open the [offline edition](https://healthcare-academic-demo-79kr.onrender.com/reviewer-offline.html) and save the complete single HTML file. Disconnect the internet and rehearse from the saved file in a modern browser. Check for “Offline copy” and a working sample note. If local files are blocked by policy, use an approved device. Never disable browser or wallet security.

The reviewer simulates transactions and uses real browser encryption. It lasts 15 minutes per tab, permits five additional UTF-8 text files of up to 32 KiB each and retains 30 recent events. Use the built-in note. No login or wallet is necessary. Reloading, closing or resetting discards this tab's state.

## Two-minute demonstration

| Time | Show and say |
|---|---|
| 0–20 s | Open Reviewer Demo. “These people are fictional. The browser encrypts the sample and simulates consent events.” |
| 20–45 s | Select Mira Vale and Encrypt sample note. “The patient controls which provider can read records.” Grant Dr. Nila Reed access. |
| 45–75 s | As Dr. Reed, view Mira's record. Test denied access to Noah. “A doctor's role alone is insufficient.” |
| 75–100 s | Revoke as Mira. Retry as Dr. Reed. “Future reads stop. A previous download cannot be recalled.” |
| 100–120 s | Show Administrator, point to the grant count and activity, then reset. “The reviewer administrator has no account-management powers.” |

## Five-minute demonstration

1. **0:00–0:45** Show the report's architecture. “A file, the key needed to read it and the consent decision live in different places. We will test what happens when only one patient changes consent.”
2. **0:45–1:30** Show the reviewer label. Encrypt Mira's note. Before granting, try a doctor read. “A denied request is part of the test.”
3. **1:30–2:30** Grant Reed access as Mira. Switch to Noah Linden and grant Dr. Evan Lake access. Show each authorized read, then try the opposite patient. “We have two independent grants.”
4. **2:30–3:15** Revoke Mira's grant. Retry both doctors. “Reed loses access. Lake still has it. A global lockout would fail this test.”
5. **3:15–4:00** Show the read-only administrator summary and a second fresh tab. Reset the second tab. “Each reviewer has a separate temporary experiment.”
6. **4:00–5:00** Open the [public evidence](acceptance.md) or a pre-saved copy. Point to the two real grants and one revocation. “These receipts came from the separate public test. Our recovery check also compared decrypted bytes. Public identifiers remain visible and a wallet alert is still under investigation.” Close both tabs.

## Technology in plain language

| Tool | Function in this project |
|---|---|
| HTML, CSS, JavaScript, React and Vite | Page structure, appearance and interactive components. Vite assembles them into browser files. |
| Node.js and npm | Run JavaScript on the server and install the versions recorded in lockfiles. |
| HTTP, HTTPS and TLS | Carry browser requests and protect their contents in transit. |
| Cookies, CORS and CSP | Carry the session, limit which origins can read responses and restrict what a page can load. |
| Argon2id | Makes offline password guesses expensive. A hash cannot decrypt a document. |
| Web Crypto and server cryptography | Browser and server tools for generating keys and protecting bytes. |
| AES-GCM, IV and tag | A fast symmetric lock, a unique starting value for that key and an integrity check. |
| RSA-OAEP | Wraps a small secret with a public key for the holder of its private key. Separate from server file-key wrapping. |
| SQL, SQLite, PostgreSQL and Neon | Structured queries, a local database file, a database server and its hosted provider. |
| IPFS, CID, Kubo and Pinata | Find objects by content, identify the requested bytes, run a local node or keep a hosted pin. |
| Solidity, EVM and Hardhat | Write contract rules, execute them and test them on a local chain. |
| Ethereum and Arbitrum Sepolia | A settlement ecosystem and a Layer 2 test network used with valueless test ETH. |
| MetaMask, ethers, ABI and RPC | A signing wallet, a JavaScript client, a contract method dictionary and calls to a chain node. |
| Git, GitHub Actions and Playwright | Version history, automated checks and browser-based workflow tests. |
| Render, PowerShell and Python | Hosts the web process, runs the Windows recovery helper and produces benchmark charts respectively. |

## Viva questions and model answers

### Foundations

1. **What is the project's central claim?** Withdrawing one patient's grant can stop that doctor's future reads while a different patient and doctor continue working.
2. **Why use synthetic data?** Public events are durable and test systems lack the governance and privacy review needed for actual care.
3. **Is IPFS a private database?** No. Anyone who can fetch the CID may obtain ciphertext. Encryption and key access provide confidentiality.
4. **Why keep a database?** Sessions, indexed searches, wrapped keys and recovery state need efficient private storage.
5. **What proves a patient's identity?** The application verifies account credentials and control of a linked address. Neither proves civil identity.
6. **Is the reviewer a blockchain transaction?** No. Its simulated events stay in memory. Public transactions have independently queryable receipts.

### Implementation

7. **Why avoid a shared relay?** If the contract uses the caller as owner, a shared signer collapses distinct patients into one address.
8. **Why use both a CID and GCM?** A content address identifies an object. A valid tag authenticates protected bytes under a secret key.
9. **Why use a fresh IV?** Reusing a nonce with the same GCM key undermines confidentiality and authenticity.
10. **Who can decrypt?** The trusted server with the master key, wrapped key and encrypted object. This is a material trust assumption.
11. **What does the administrator see?** The reviewer sees counts and activity only. Full administrative governance is exercised separately with isolated accounts.
12. **How do you handle rejected signatures?** Leave the operation unsuccessful. Never manufacture a receipt or fall back to simulated consent.
13. **What does a 502 prove?** Only that the gateway failed to provide a valid upstream response. Reconcile the operation before retrying.
14. **Why keep SQLite?** It supports lightweight local development without cloud accounts. A disposable web filesystem requires external persistence.

### Analysis and defense

15. **Is a transaction hash sufficient?** No. Check the intended network, contract, sender, decoded arguments, receipt status, event and canonical finality.
16. **Why keep an operation journal?** The database and blockchain cannot commit atomically together. A durable hash lets the application reconcile after interruption.
17. **What does revocation fail to do?** It cannot erase public history, retrieve screenshots or invalidate plaintext already copied.
18. **Does the surviving grant matter?** Yes. Only testing denial after revocation would let a broken system that denies everyone pass.
19. **Does Layer 2 prove cost savings here?** No. Gas units and local timings are insufficient for an equivalent economic comparison.
20. **Why report p95?** A median hides slower requests. With 25 observations, p95 is the second slowest, so interpret it cautiously.
21. **Why did PostgreSQL take longer?** The measured path includes adapter serialization and loopback communication. Other configurations need separate tests.
22. **What is the biggest privacy limitation?** Wallet-to-provider associations and timing can reveal relationships even when bytes remain encrypted.
23. **Can the project operate for three months?** Intermittent academic use is feasible within quotas. Provider changes and outages preclude an uptime guarantee.
24. **What would you change before a clinical pilot?** Resolve warnings, commission security and privacy review, assess metadata exposure, verify professional identities and rehearse independent key recovery.

## Zero-cost operations calendar

Render reported a Free web service with application auto-deploy disabled. Neon reported a Free organization. Pinata Free was confirmed by the owner. Arbitrum Sepolia uses free test ETH and public RPC. No paid upgrade was made. This is a plan check, not an audit of invoices, all account add-ons or future prices.

| Period | Actions and evidence to retain privately |
|---|---|
| Before day 1 | Record the release, current free tiers, quota reset dates, encrypted backups and successful recovery time. Download the fallback and report. |
| Weekly for 13 weeks | Open health and reviewer manually. Check usage, provider notices, gateway access, failed operations and recent CI. Record totals without secrets. Stop new writes at 80% of any cap as a conservative local rule. |
| Month 1 | Reconfirm plan names and build minutes, test offline access on the presentation device, restore a backup into an isolated local database. |
| Month 2 | Review restricted access and provider tokens. Compare confirmed CIDs to pins. Review pending hashes. Rehearse restoration with the original keys. |
| Month 3 | Repeat recovery and authorization checks before evaluation. Save final evidence. Agree retention and shutdown dates before removing any resources. |

Recheck [Render](https://render.com/docs/free), [Neon](https://neon.com/pricing) and [Pinata](https://pinata.cloud/pricing) against each actual dashboard. Planning figures from the deployment runbook are 750 shared Render instance hours monthly, 100 Neon CU-hours per project monthly and 1 GB Pinata storage with 500 files. Render can sleep after 15 idle minutes. Allow a cold start before the presentation. Keep Neon suspension enabled. Avoid automated keep-alives, paid RPC, billing upgrades and unnecessary CI reruns. If a free allowance changes, pause affected operations and use the downloaded reviewer.

## Backup, incident response and rollback

1. **Capture a consistent set.** Pause writes. Record the release SHA, chain ID, contract address, schema version, journal status and provider inventory. Use a trusted private machine. Supply database credentials using a restricted PostgreSQL service definition with certificate verification and a protected password file. Never include passwords in commands.
2. **Back up privately.** In a restricted encrypted directory use `pg_dump --format=custom --no-owner --no-acl --dbname=service=health_source --file=academic.dump`. Store a second encrypted copy separately. Export the corresponding ciphertext objects and CID manifest where permitted. Preserve original master and legacy keys separately in an encrypted vault. Protect the Windows journal as signing material. Never publish database dumps, journals, cookies or environment files.
3. **Test restore.** Use a different empty local target and `pg_restore --single-transaction --no-owner --no-acl --dbname=service=health_restore academic.dump`. Verify target identity before running. Compare counts, permissions and journals, validate ciphertext and test synthetic decryption in isolation. For SQLite use the [native backup procedure](../database.md). Never restore over the personal database.
4. **Triage failures.** On 502 or 503 check service health and deployment logs, then database reachability and RPC finality. On a missing pin or tag failure stop downloads for the affected object, check provider and original key version, then compare with backup. Do not reset the key or delete a confirmed pin. On a pending transaction check its original receipt before any further action.
5. **Contain suspected compromise.** Stop affected writes, restrict service access, preserve redacted evidence and invalidate affected sessions. Replace compromised provider credentials privately. Plan key rewrapping separately with a verified recovery copy. Escalate unresolved wallet alerts to official support.
6. **Restore service.** For a code fault select the known-good Render deployment of 33ff5b0 with matching environment and schema. Preserve the current database if compatible. If data restoration is needed, reconcile later writes and public transactions first. Switch only one writer to the verified target. Check health, logins, both permitted and denied reads, and the [recovery procedure](../live-recovery.md) before reopening writes.
7. **Undo documentation only.** Revert only the handover commit on enhancement/cloud-deployment using git revert. Review the diff before pushing. No service rollback, force push, migration or key change is necessary for a documentation revert. Public events and prior downloads remain outside rollback.
