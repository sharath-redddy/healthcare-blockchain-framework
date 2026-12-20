# Phase 10 acceptance and handover record

**Decision.** Suitable for a supervised synthetic demonstration using the reviewer. Keep interactive MetaMask use on hold. Clinical release, continuous availability and independent security certification remain outside acceptance.

The tested [application commit](https://github.com/sharath-redddy/healthcare-blockchain-framework/commit/33ff5b01c751a0a712721d0abafb0d57591ae660) is 33ff5b0. Its [GitHub Actions run](https://github.com/sharath-redddy/healthcare-blockchain-framework/actions/runs/50633916285) concluded successfully. Check the [branch workflow](https://github.com/sharath-redddy/healthcare-blockchain-framework/actions/workflows/blockchain-tests.yml?query=branch%3Aenhancement%2Fcloud-deployment) for the separate documentation run. No change to the deployed application is required.

## What was observed

- Public HTTPS checks reached [home](https://healthcare-academic-demo-79kr.onrender.com/), health, three role login pages and both reviewer entries. An unauthenticated records request returned 401. Invalid and cross-origin registration attempts returned 403. Frame protection was present. One probe measured 1,062 ms for health, 574 ms for home and 292 ms for reviewer HTML. These are individual HTTP observations, excluding full page rendering.
- Chromium exercised the [hosted reviewer](https://healthcare-academic-demo-79kr.onrender.com/reviewer.html) using live response bytes through a TLS-validating Node transport because native Chromium had a certificate error here. Two tabs, narrow viewport, all roles, sample encryption, allowed and denied reads, reset, reload and expiry passed. The demo issued no application API calls or cookies in the test.
- The [downloaded fallback](https://healthcare-academic-demo-79kr.onrender.com/reviewer-offline.html) passed offline sample encryption, grant, doctor read and administrator count checks. Managed Chromium blocked file navigation. The fixture supplied the downloaded HTML in memory with networking disabled and asserted no further requests. Direct opening on the evaluator's device remains a rehearsal step.
- Local Chromium used synthetic full-portal sessions for patient, doctor and administrator login, refresh and logout. Governance checks ran against isolated data. The hosted admin login page was reachable. No privileged hosted login or live user mutation was attempted.
- A read-only Neon count showed two Pinata records with wrapped keys, five confirmed operations, one active grant and one revoked grant. The operator's Phase 9 recovery output after restart confirmed four logins, independent wallet roles, original plaintext and isolation. The operator repeated recovery during acceptance and reported PASS. This uses existing synthetic identities held privately on Windows. No new restart was needed.

## Arbitrum Sepolia evidence

Chain 421614. [Contract](https://sepolia.arbiscan.io/address/0x2604c7EF3FE6605086ca1Ae1b00dc75335dd1efe) and [creation transaction](https://sepolia.arbiscan.io/tx/0x90636bb777039ce217ef503f5596ba36b052cc409fb023fef6995d70b7c2702f). For the five transactions below, the acceptance RPC check found status 1, the expected destination, a block at or below the finalized height and a decoded event whose patient matched the sender. This is receipt verification. No explorer source-verification badge is claimed.

| Patient action | Event | Finalized block | Explorer |
|---|---|---:|---|
| A registers record | RecordAdded | 339336836 | [0xf299fbe50…](https://sepolia.arbiscan.io/tx/0xf299fbe50fde3d0538559cfba7c330787c9536aeeb4f245c9ea26f8e0472540d) |
| B registers record | RecordAdded | 339336868 | [0x86f94a0ef…](https://sepolia.arbiscan.io/tx/0x86f94a0ef6e08f4eb413128a7ef94b19d00bbf743b310e5b2b96b6bd729a1316) |
| A grants X | AccessGranted | 339340536 | [0x648505dcd…](https://sepolia.arbiscan.io/tx/0x648505dcd5f6928189ee52acc38dbcff4788ccb9de82ed46475d79318177fe62) |
| B grants Y | AccessGranted | 339340591 | [0xdb69f0903…](https://sepolia.arbiscan.io/tx/0xdb69f09032a83fd9c9dfaa8b12b1d14ce3aea45ad63ad8f06e6b7210cb193c1d) |
| A revokes X | AccessRevoked | 339344602 | [0x42aaec527…](https://sepolia.arbiscan.io/tx/0x42aaec52718f6b2c627b114af6e7ce4b25335d0ec06157e4e290eeb2ba13f192) |

A separate hasAccess query returned false for A/X, A/Y and B/X, and true for B/Y. A receipt alone does not prove successful decryption. That evidence comes from the recovery test.

## Wallet warning investigation

The user reported a high-risk connection alert, proceeded, then disconnected. The dashboard showed an initial network mismatch and later Arbitrum Sepolia. The mismatch cannot establish the warning's cause. The exact warning, classification and complete wallet history were unavailable.

The two hosted HTML entries, offline copy and six JS/CSS assets matched the staged build byte for byte at inspection. The source separates account requests, test-network switching and challenge signing. These checks do not clear the domain, reconstruct what was signed or rule out prior compromise.

Keep wallet protection on. Cancel any warning. Disconnect the site in wallet permissions, inspect activity and token approvals independently, and seek [official MetaMask support](https://support.metamask.io/) with only the domain, warning wording and redacted evidence. Disconnecting does not revoke prior approvals. Never send a seed phrase or key. Resume interactive testing only after the alert is resolved and independently reviewed. Use the isolated reviewer meanwhile.

## Handover boundaries

No real documents, production credentials or new paid subscriptions were required. The service remains on the application baseline. Existing permanent events cannot be rolled back. Use the [operations manual](guide.md) before any deployment change.

## Regression evidence

The local run used an archived checkout of 33ff5b0, installed dependencies from the workspace, disposable loopback databases and an isolated Kubo daemon. The [CI definition](../../.github/workflows/blockchain-tests.yml) specifies clean dependency installation. Local observations follow.

| Check | Observed result |
|---|---|
| Original backend runner | 21 of 21 suites passed |
| Security, storage and database groups | 10, 10 and 6 passed respectively, including backup and restoration |
| IPFS and wallet checks | 28 of 28 passed |
| Solidity | 21 tests passed, including the original suite. Both ABI and runtime checks passed |
| SQLite + local Hardhat | 12 groups with mock files, 12 with Kubo, 15 with simulated Pinata and 16 with simulated finality |
| PostgreSQL | All 29 isolated fixtures passed, including storage, Kubo, Hardhat and finality |
| Browser and build | Lint, production and hosted builds passed. Four network, six reviewer and two hosted checks passed |
| Production dependency checks | npm audit with development dependencies omitted reported zero known issues in each package at the time of testing |
| Performance data | Archived summaries and live-probe lockout checks passed. No fresh comparison benchmark was claimed |

A successful synthetic run is evidence for the tested paths only. It cannot guarantee that wallet providers, RPC services or encrypted object gateways will remain available.
