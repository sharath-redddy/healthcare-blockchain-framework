# A Patient-Centric Blockchain-Based Framework with Layer-2 Integration for Secure and Scalable Healthcare Data Management

[![Test Suite](https://img.shields.io/badge/tests-16%20passed%20%7C%200%20failed-emerald.svg)](./backend/src/tests/runAll.js)
[![Vite Build](https://img.shields.io/badge/vite-production%20ready-cyan.svg)](./frontend)
[![Solidity](https://img.shields.io/badge/solidity-0.8.24-violet.svg)](./blockchain/contracts/HealthcareRecords.sol)
[![Encryption](https://img.shields.io/badge/crypto-AES--256--GCM%20%2B%20RSA--OAEP-blue.svg)](./backend/src/services/crypto)

A research-grade full-stack decentralized healthcare framework empowering patients with sovereign ownership and fine-grained access control over their electronic health records (EHR). Encrypted medical records are stored off-chain in decentralized IPFS storage, while Ethereum Layer-2 smart contracts orchestrate access grants, revocations, and immutable audit logs with high throughput and near-zero gas costs.

> **Source of Truth:** Design decisions conform strictly to the **Project Abstract**. The IEEE base paper (*Tarannum & Abidin, ISACC 2025*) serves as a conceptual reference; where it differs (e.g. zkSync vs. Polygon/Arbitrum), the Abstract specifications prevail.

---

**[Reviewer Demo](docs/reviewer-demo.md)** — Select Reviewer Demo on the landing page to try all three roles with fictional records, browser encryption and simulated transactions. No login, MetaMask or test ETH is required.

## 🏛️ System Architecture

```
                    ┌──────────────────────────────────────────────┐
                    │               React + Vite UI                │
                    │   Patient Portal │ Doctor Portal │ Admin     │
                    └──────────────────────┬───────────────────────┘
                                           │ HTTP / REST
                                           ▼
                    ┌──────────────────────────────────────────────┐
                    │             Node.js Backend Layer            │
                    │  • Auth & RBAC      • AES-256-GCM Encryption │
                    │  • Multipart Parser • RSA-OAEP Key Exchange  │
                    │  • Audit Logging    • Receipt Verification (Ethers)
                    └──────────────┬────────────────┬──────────────┘
                                   │                │
            CID & Metadata Only   │                │ Encrypted Ciphertext
                                   ▼                ▼
     ┌────────────────────────────────────┐   ┌───────────────────────────┐
     │      Layer-2 Smart Contract        │   │    Decentralized IPFS     │
     │     (Hardhat / Arbitrum Sepolia)   │   │  (Pinata Cloud / Local)   │
     │ • HealthcareRecords.sol            │   │                           │
     │ • Access Matrix & Permissions      │   │ • AES-256 encrypted blobs │
     │ • Immutable Event Logs             │   │ • Zero plaintext exposure │
     └────────────────────────────────────┘   └───────────────────────────┘
```

---

## 🚀 Key Features by Module

| Module | Component | Description | Status |
|---|---|---|---|
| **Module 1** | Foundation | Monorepo structure, environment configs, zero-dependency backend core | ✅ Verified |
| **Module 2** | User & Role Management | `PATIENT`, `DOCTOR`, `HOSPITAL_ADMIN` role enforcement and in-memory store | ✅ Verified |
| **Module 3** | Patient Dashboard | Document upload portal, record timeline, active credentials | ✅ Verified |
| **Module 4** | Medical Record Upload | Native zero-dependency streaming binary multipart parser, MIME & size checks | ✅ Verified |
| **Module 5** | AES-256-GCM Encryption | Authenticated symmetric envelope encryption; random 32-byte key per document | ✅ Verified |
| **Module 6** | IPFS Integration | [Pinata, Kubo and mock encrypted storage](docs/encrypted-storage.md) | Local and simulated checks |
| **Module 7** | Smart Contracts | `HealthcareRecords.sol` managing role registry, CID indexing, and access events | ✅ Verified |
| **Module 8** | Layer-2 Integration | Patient-signed transactions and receipt checks on local Hardhat | ✅ Verified |
| **Module 9** | Access Control Engine | Patient-controlled grant/revoke workflows with real on-chain enforcement | ✅ Verified |
| **Module 10** | Asymmetric Key Exchange | RSA-OAEP (2048-bit, SHA-256) per-provider AES key re-encryption | ✅ Verified |
| **Module 11** | Doctor / Provider Access | Provider portal, authorized patient record queries, permission verification | ✅ Verified |
| **Module 12** | Retrieval & Decryption | On-chain authorization check, IPFS fetch, RSA unwrapping, AES-GCM decryption | ✅ Verified |
| **Module 13** | Audit Trail & Admin | Tamper-evident event stream (`RECORD_CREATED`, `ACCESS_GRANTED`, etc.) | ✅ Verified |
| **Module 14** | Security Hardening | IDOR defense, path traversal guards, ciphertext tampering checks, security headers | ✅ Verified |
| **Module 15** | End-to-End System Tests | Master 18-step integration scenario covering patient, doctor, and chain flows | ✅ Verified |
| **Module 16** | Premium UI/UX | Dark-mode-first glassmorphism design system (Inter + JetBrains Mono) | ✅ Verified |
| **Module 17** | Research Documentation | Comprehensive architecture guides, logs, and verification runbooks | ✅ Verified |

---

## ⚙️ Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| **Frontend** | React 18, Vite 7 | Fast HMR, responsive SPA, custom modern CSS design system |
| **Backend** | Node.js (Built-in `http`, `crypto`) | Zero runtime dependency overhead for core routing & crypto |
| **Blockchain** | Solidity 0.8.24, Hardhat, Ethers.js v6 | Hardhat local and Arbitrum Sepolia |
| **Decentralized Storage** | IPFS (Pinata / Kubo / Local Mock) | Off-chain storage for medical data; CIDs stored on-chain |
| **Symmetric Encryption**| AES-256-GCM | Authenticated encryption preventing ciphertext tampering |
| **Asymmetric Key Wrap** | RSA-OAEP (SHA-256, 2048-bit) | Secure delivery of document AES keys to authorized providers |
| **Audit Layer** | Smart Contract Events + Backend Audit Service | Dual-layer auditing (on-chain immutable logs + queryable events) |

---

## 🛠️ Quickstart & Local Setup

### 1. Prerequisites
- **Node.js** 24 LTS
- **npm** 11
- Modern Web Browser (MetaMask extension optional for live on-chain tests)

### 2. Clone & Inspect Workspace
```powershell
cd healthcare-blockchain-framework
```

### 3. Backend Setup & Test Suite

SQLite remains the local default. For PostgreSQL, set the backend-only `DATABASE_URL`. Production requires PostgreSQL. Before pointing the application at existing data, back up the database and keys and rehearse on an isolated copy. See [database selection, Neon Free setup, migrations and recovery](docs/database.md).
Use a separate terminal for each service and start in the repository root.

```powershell
cd backend
npm ci
npm test
node src/tests/verifySqlitePersistence.js
npm start
```

The development API listens on loopback port 4000. Use synthetic data. For a local simulation set `ENABLE_MOCK_BLOCKCHAIN=true` and `IPFS_PROVIDER=mock` in the ignored `backend/.env`. To test local IPFS, start Kubo on loopback port 5001 and run `node src/tests/realIpfsAndWallet.test.js` from the backend directory.

- Use `npm run create-admin` on a trusted terminal and enter the password at the prompt. Sign in through the existing administrator portal.
- Sessions use HttpOnly cookies with a 30-minute idle timeout and a 24-hour maximum lifetime. Local Vite origins on ports 5173 and 4173 are allowed. Configure exact comma-separated origins with `ALLOWED_ORIGINS` for other ports or HTTPS.
- Link a wallet by signing with the selected MetaMask account. An administrator provisioning a profile with a wallet needs a signature from that wallet. A profile can also be created without a wallet.
- For patient or doctor recovery, verify identity separately and use `npm run issue-reset` in a private terminal. Convey the single-use token securely. It expires after 15 minutes. No email provider is configured.
- Back up the database, encrypted storage and original encryption key separately. A new local database can create a private `backend/.local-master.key`. Existing installations should retain their original `MASTER_ENCRYPTION_KEY`. Production requires a private 64-character hexadecimal key. During a transition, `LEGACY_MASTER_ENCRYPTION_KEY` enables reads with the previous key. Keep it available until every old envelope has been migrated and verified. Changing configuration alone does not re-encrypt old records.

For Pinata Free setup, quota checks, the optional live probe and recovery, see [Encrypted storage and recovery](docs/encrypted-storage.md). Public IPFS can expose encrypted objects and metadata. Use synthetic files only.

### 4. Frontend Setup & Build
```powershell
cd frontend
npm ci
npm run lint
npm run build     # Verifies production asset bundling
npm run dev       # Starts Vite development server at http://localhost:5173
```

### 5. Patient-signed transactions on local Hardhat

Use Node 24 and install the backend dependencies first. Run the following in a clean checkout with no personal wallet configuration.

```sh
cd blockchain
npm ci
npm test
npm run test:integration
```

The integration test compiles Solidity, compares both application ABIs and the deployed bytecode hash, then starts a loopback node and API with a temporary SQLite database, synthetic files and disposable wallets. The default uses local mock storage and real Hardhat transactions. To check ciphertext with an offline Kubo daemon on loopback ports 5001 and 8080, set `INTEGRATION_KUBO=true` before running the integration command. If an intentional contract change requires regeneration, compile first and run `node scripts/contractSpec.js --write` from `blockchain/`.

See the [Arbitrum Sepolia guide](docs/arbitrum-sepolia.md) for free test wallets, the read-only RPC check, deployment verification, finality and interrupted transaction recovery. Run `npm run test:finality` in blockchain for local simulation of public network conditions.

For the browser workflow run `npx hardhat node --hostname 127.0.0.1` and, in another terminal also in `blockchain/`, run `npx hardhat run scripts/deploy.js --network localhost`. Keep this node running. Use its printed deployment address in both applications. Set these values in the ignored `backend/.env` file.

```ini
ENABLE_MOCK_BLOCKCHAIN=false
RPC_URL=http://127.0.0.1:8545
CHAIN_ID=31337
CONTRACT_ADDRESS=<local deployment address>
DB_PATH=./database/hardhat.sqlite
IPFS_PROVIDER=mock
```

Set `VITE_CHAIN_ID=31337` and `VITE_CONTRACT_ADDRESS=<same local deployment address>` in `frontend/.env`. Restart both services or rebuild Vite. Use a separate development wallet profile with distinct, locally funded test accounts. Never use personal wallets or send funds to Hardhat accounts. Select the matching account for each login, link the wallet and approve role registration if prompted. For a previously linked wallet, use **Verify wallet role**. The patient signs each record registration, grant and revocation. The API needs no signing key.

- A pending request does not publish a record or grant. After an interruption, use **Check transaction**. API restart also checks outstanding requests. Cancel an unsigned request only if it was never sent. A dropped transaction stays pending until mined or replaced using the same nonce.
- Keep a separate database for each Hardhat chain and for mock demos. Restarting the default Hardhat node erases its history. Preserve the database, storage and original encryption key for owner recovery. Old relay and mock entries cannot establish verified sharing on a new deployment.
- For offline simulations explicitly set `ENABLE_MOCK_BLOCKCHAIN=true`. With mock disabled and both RPC and contract unset, uploads are off-chain only. A configured connection failure never creates simulated confirmations. Use synthetic files even on localhost. An abandoned upload can leave encrypted bytes in storage.
- This local workflow trusts the local RPC and one mined block. It does not deploy to public networks or index arbitrary wallet actions. A grant requires the confirmed application entry and current contract authorization.

---

## 🔐 Security & Privacy Guarantees

1. **Zero Plaintext at Rest**: Medical records are encrypted in-memory before being dispatched to storage. Neither IPFS nor the backend local disk ever stores unencrypted clinical files.
2. **Patient Data Sovereignty**: Access permissions are checked against the smart contract state `hasAccess(patient, provider)`. Doctors and hospital administrators cannot bypass this gate.
3. **Authenticated Encryption**: AES-256-GCM uses a unique 12-byte IV and 16-byte authentication tag for every file. Any alteration of stored ciphertext immediately aborts decryption.
4. **Key Segregation**: AES document keys are envelope-wrapped. When sharing with an authorized physician, the key is securely wrapped with the doctor's RSA-2048 public key and decrypted only by the doctor's private key.
5. **No Key Leaks in Audit Logs**: The audit service captures action metadata (actor ID, target ID, event type, timestamp) but rigorously scrubs document payloads, passwords, and private keys.

---

## Academic cloud deployment

The [Render Free runbook](docs/render-free.md) covers the single-service build, external verification, free-tier limits, offline reviewer and rollback. Local development keeps its existing configuration.

## Local measurements and automation

See the [benchmark report, comparison charts and raw samples](benchmarks/README.md) and the [GitHub Actions regression workflow](.github/workflows/blockchain-tests.yml). The suite uses offline Kubo, local Hardhat and disposable databases. Live probes are opt-in and excluded from automation.

## 🧪 Test Coverage (21 backend suites plus security regressions)

Run `npm test` in `backend/` for all 21 suites and the security regressions. Coverage includes
- `roleService.test.js` — Role definitions and validation.
- `api.test.js` — HTTP server routes and error handling.
- `multipart.test.js` — Binary-safe streaming multipart parser.
- `uploadLimits.test.js` — File size boundaries (5 MB max) and rejection logic.
- `aesService.test.js` — AES-256-GCM encryption, decryption, authentication tag verification.
- `ipfsService.test.js` — IPFS pinning, CID hashing, mock filesystem storage.
- `recordPipeline.test.js` — Upload → encrypt → store → retrieve round-trip.
- `blockchainService.test.js` — Ethers.js abstraction, address validation, error reporting.
- `accessRoutes.test.js` — Access grant, revocation, and status endpoints.
- `keyExchangeService.test.js` — RSA-OAEP keypair generation, key wrapping/unwrapping.
- `keyRoutes.test.js` — Asymmetric key generation and public key registry.
- `providerAccess.test.js` — Doctor access filtering based on active grants.
- `retrievalDecryption.test.js` — End-to-end authorized decryption flow.
- `auditTrail.test.js` — Tamper-evident logging and role-scoped log access.
- `securityHardening.test.js` — Path traversal, IDOR, tampering, security headers.
- `finalE2E.test.js` — Master 18-step full system acceptance test.

---

## 📄 License & Academic Attribution
This project was developed for research in decentralized healthcare data architectures based on the project abstract:
*“A Patient-Centric Blockchain-Based Framework with Layer-2 Integration for Secure and Scalable Healthcare Data Management.”*
