# System Architecture

This document reflects what is **actually implemented**, updated as each module is completed. Source of truth for design intent: the Project Abstract.

## Layers

### 1. Frontend Layer — `frontend/`
React.js (Vite) + MetaMask. User interface for Patients, Doctors, and Hospital/Admins. Handles wallet connection, record upload UI, access management, permission control, doctor retrieval & decryption view, and admin audit trail explorer.
**Status:** Fully implemented across all 4 role portals (Patient, Doctor, Admin, Roles) with full responsive styling, dark-mode-first aesthetic, glassmorphism, and live API client integrations. Production build verified with Vite.

### 2. Application / Backend Layer — `backend/`
Node.js. Mediates between frontend and blockchain/IPFS; hosts encryption logic and API endpoints.
**Status:** Zero-dependency core routing via Node.js built-in `http` module. Complete REST API for roles, users, wallet linking, medical record upload, AES-256 envelope encryption, IPFS storage (Pinata, Kubo or mock), patient-signed blockchain access control, RSA-OAEP asymmetric key exchange, authorized provider retrieval & decryption, audit trail logging, and production HTTP security headers.

### 3. Blockchain Layer — `blockchain/`
The Solidity contract runs on local Hardhat and supports opt-in deployment to Arbitrum Sepolia. It handles
- Patient-controlled access grants/revocations
- Permission verification (`hasAccess`)
- CID/file references (not the files themselves)
- Immutable audit log entries (`AccessGranted`, `AccessRevoked`, `RecordAdded`)
The backend verifies patient-signed transactions through a read-only RPC. [Arbitrum Sepolia](arbitrum-sepolia.md) requires a verified deployment and finalized transaction evidence. Offline blockchain simulation requires explicit opt-in. A connection failure never enables simulation.

### 4. Storage Layer — IPFS
Off-chain storage for **AES-256 encrypted** medical files. Only the resulting CID is referenced on-chain.
The [storage service](encrypted-storage.md) validates provider configuration, records a non-identifying upload reference in the configured database and sends encrypted bytes to Kubo, local mock storage or Pinata v3. Remote uploads require a validated CID and byte-for-byte read-back. Each record keeps its original provider. Production rejects mock writes and missing provider settings.

### 5. Security Layer
- **AES-256-GCM** — authenticated symmetric encryption for medical documents. Random 32-byte key per file.
- **RSA-OAEP (SHA-256)** — secure asymmetric exchange of AES file keys for authorized providers.
**Status:** Fully implemented and integrated into upload and authorized retrieval pipelines. Envelope encryption wraps file keys under master key; provider retrieval re-wraps the AES key using the provider's RSA-2048 public key, decrypted securely using their private key. Verified against tampering and key substitution.

### 6. Audit Layer
Tamper-evident logging of all security and access-relevant events (upload, grant, revoke, decryption/access).
**Status:** Fully implemented. Contract emits on-chain events (`AccessGranted`, `AccessRevoked`, `RecordAdded`); backend audit service (`auditService.js`) logs all lifecycle actions with role-scoped querying (`/api/audit/patient/:id` for patient privacy and `/api/audit/all` restricted to `HOSPITAL_ADMIN`). Plaintext contents and private keys are never logged.

## Role Model (added Module 2)

Defined once in `backend/src/constants/roles.js` (and mirrored in `frontend/src/constants/roles.js`) so every later module references the same three values instead of redefining role strings:

| Role constant | Meaning | Can do (this module) | Cannot do (by design) |
|---|---|---|---|
| `PATIENT` | Record owner | Register with this role | N/A yet — upload/grant/revoke arrive in later modules |
| `DOCTOR` | Requests access | Register with this role | Cannot self-grant access to any record |
| `HOSPITAL_ADMIN` | Administrative role | Register with this role | Cannot override patient-controlled permissions |

The `User` model (`backend/src/models/User.js`) validates `role` against this list at construction time and rejects anything else. A wallet link requires a session-bound signature. Hardhat mode additionally checks the registered role, transaction and event against the configured deployment.

## Key Management (Module 5 master-key envelope; Module 10 adds RSA-OAEP)

Each medical file gets its own randomly generated AES-256 "file key" (`aesService.generateFileKey()`). The file is encrypted with that key using AES-256-**GCM** (authenticated — wrong key or tampered data causes decryption to throw, not silently corrupt). The file key itself is then "wrapped" (encrypted) under a server-side master key and stored in the record's metadata as `wrappedFileKey` — never in plaintext, never sent to the frontend, never sent to IPFS. **This part is unchanged since Module 5** and still backs every record uploaded through the live pipeline.

**Module 10** adds `keyExchangeService.js`: RSA-OAEP (SHA-256) wrap/unwrap of an arbitrary AES key for one recipient's public key, using Node's built-in `crypto` (no new dependency). This is proven end-to-end in `keyExchangeService.test.js` (file → AES encrypt → AES key → RSA-OAEP wrap → unwrap → AES decrypt → original file). **It does not yet replace** the master-key wrapping in the live upload pipeline — that remains a deliberate next step for when authorized doctor/hospital record retrieval is built (Module 12), at which point `wrapFileKey`/`unwrapFileKey` in `aesService.js` would be swapped for per-recipient RSA wrapping without needing to touch `encryptMedicalFile`/`decryptMedicalFile` themselves.

Private keys generated via `POST /api/users/:id/keys` are held in `devKeyVault.js`, explicitly documented as **local-development-only**, not production key custody — a real system would generate keys client-side, which doesn't exist yet in this project. Public keys (not secret) live in `publicKeyRegistry.js` and are freely returned via `GET /api/users/:id/public-key`.

The master key itself comes from `MASTER_ENCRYPTION_KEY` (backend/.env, 64-char hex). If unset, an ephemeral key is generated per process with a loud console warning — acceptable for now since the record store is in-memory and resets on restart too, but not suitable beyond a single dev session.

## Data Flow

```
Patient (via Patient Interface)
  → Select Medical Record
  → Backend Upload Endpoint (validates patient/role/filetype/size)
  → AES-256-GCM Encryption (random per-file key, wrapped under master key)
  → Encrypted File
  → Configured storage provider and CID verification
  → CID / File Reference
  → Record Metadata (stored in-memory; returned to Patient Interface)
```

**Implemented through Module 6** (upload → encrypt → store → CID → metadata display).

```
Patient
  → Access Management UI (link wallet, select doctor/hospital)
  → POST /api/access/grant or /revoke (backend validates patient/provider/role/wallet first)
  → API journals the intended action and returns HTTP 202
  → Patient signs with the linked wallet on Hardhat chain 31337
  → HealthcareRecords.sol grantAccess()/revokeAccess()
  → AccessGranted / AccessRevoked event
  → POST /api/chain/operations/:id with the transaction hash
  → API verifies sender, call, receipt, canonical block, event and contract state
  → The database commits the permission and confirmation together
```

**Implemented across all layers (Modules 9, 11, 12, 13, 14, 15):** Record CIDs are referenced on-chain, permissions are checked prior to retrieval, and confirmed transactions are logged in the configured database. Record registration uses the same journal with the encrypted file CID and a wrapped file key. Startup recovery searches events after the saved starting block when a browser did not supply the hash.

## Access Flow (Doctor / Hospital Retrieval & Decryption — Fully Implemented)

```
Doctor / Hospital
  → Request Accessible Records (/api/provider/records?providerId=...)
  → Backend checks provider role & queries Smart Contract hasAccess(patient, provider)
  → Filtered list of authorized patient records returned
  → Doctor requests decrypted record (/api/records/:id/decrypt?requesterId=...)
  → Smart Contract Permission Verified on-chain
  → Encrypted File retrieved from IPFS (Pinata / Kubo / Local Mock)
  → AES File Key unwrapped via Master Key
  → File Key re-wrapped with Doctor's RSA-2048 Public Key via RSA-OAEP
  → Key unwrapped with Doctor's Private Key
  → AES-256-GCM Decrypts File with Auth Tag Verification
  → RECORD_ACCESSED Event Emitted to Audit Trail
  → Authorized Doctor views / downloads byte-identical plaintext file
```

## Deviations from the IEEE Base Paper (intentional, per Abstract)

| Aspect | Base Paper | This Project (per Abstract) |
|---|---|---|
| Layer-2 network | zkSync | Polygon / Arbitrum |
| Storage provider mentioned | Generic IPFS/cloud | IPFS via Pinata API |

No other deviations currently exist. This table will be updated only if a genuine conflict arises during implementation.


## Database access

The [database adapter](database.md) supports SQLite for local development and PostgreSQL via a bounded worker connection. All service queries use the same parameterized interface. Transaction-scoped locks serialize competing writes for authentication, wallet changes, account deletion and clinical record publication. Network calls and wallet prompts happen outside those transactions.
