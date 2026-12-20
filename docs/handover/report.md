# A Patient-Centric Blockchain-Based Framework with Layer-2 Integration for Secure and Scalable Healthcare Data Management

**Final-year project report | Academic prototype | Application revision 33ff5b0**

## Abstract

Can a patient withdraw one doctor's permission without disturbing another patient's care? This study tests that question in a synthetic two-patient, two-doctor system. The application separates encrypted files, account metadata and a public record of consent. Patients sign transactions on Arbitrum Sepolia. A server verifies those transactions and controls decryption. After both independent grants, each doctor could retrieve the assigned document and neither could retrieve the other. After the first patient revoked access, only the second pairing remained authorized. A recovery run reproduced the restriction and the original document contents. Local tests measured the cost of encryption, storage, database access and contract calls. The observed results support a limited coursework demonstration. They do not establish clinical suitability, large-scale throughput or lower fees than another chain.

## 1. Problem, objectives and scope

A patient who shares a laboratory result may want to withdraw a doctor's access when a referral ends. If software checks only whether the requester is a doctor, a valid clinical account can reach the wrong patient's data. If a shared relay signs every transaction, the contract may also identify that relay as the owner. A successful interface message alone cannot establish who authorized the action.

The project has four testable objectives.

1. Bind a verified wallet to the correct account and associate each write with its patient.
2. Keep document plaintext out of public storage while recovering the exact original for authorized readers.
3. Deny unapproved pairs, preserve unrelated grants and recover consistent state after interruption.
4. Provide an affordable demonstration and measure its component costs under stated conditions.

The unit of consent is a patient and provider pair. This design does not offer per-document exceptions, emergency overrides, medical credential verification or integration with a hospital's clinical record system. All experiments use synthetic records.

## 2. Literature and design choices

Azaria et al. [1] describe MedRec, which uses blockchain for medical data access and permission management. Its relevance is the separation between permission history and the underlying clinical information. Here a permission event is independently observable, but obtaining a readable record still depends on a trusted application.

Zhang et al. [2] propose FHIRChain for exchanging clinical data using digital identities and references. Their work highlights a separate problem. Two systems may agree about who can read a document yet interpret its contents differently. This project tests access to file bytes. It does not implement FHIR resources or validate clinical meaning.

NIST SP 800-38D [3] defines GCM authenticated encryption. The project needs both confidentiality and a way to reject changed content. Decryption must check the tag before releasing a document. RFC 9106 [4] explains Argon2 and memory-hard password processing. Password verification protects account access, while a separate hierarchy of encryption keys protects stored files. Resetting a password does not reconstruct a lost master key.

| Dimension | Illustrative central portal | Implemented prototype |
|---|---|---|
| Permission authority | Server-maintained grant | Patient signature plus server enforcement |
| Audit | Operator controls the log | Public events plus local application audit |
| Documents | Managed file store | Encrypted objects addressed by CID |
| Revocation | Change local policy | Reconcile a finalized event with local policy |
| Trade-off | Simple private operations | Public metadata, wallet risk and finality delay |

The comparison describes a design alternative. No competing hospital system was benchmarked. A central portal can also encrypt files and implement sound authorization. The additional property tested here is independently inspectable consent history.

## 3. Architecture and implementation

React organizes the three portals into components. Vite builds the browser assets served alongside the Node.js API on one Render service. A single origin simplifies session cookies. SQLite provides a local file database. PostgreSQL on Neon persists hosted data independently of the web process. A versioned schema and a shared adapter keep the same ownership checks across providers.

The API validates sessions, roles and resource ownership before decryption. A wallet challenge links an address to an authenticated identity. MetaMask supplies the signing interface for interactive use. The test harness can instead use isolated synthetic signers. Ethers encodes contract calls and decodes events. Solidity defines the contract, Hardhat provides repeatable local execution and Sepolia supplies a public Layer 2 test environment.

### Figure 1. Deployment architecture

```mermaid
flowchart LR
 A[Portal] -->|HTTPS| B[Render API]
 B --> C[Neon PostgreSQL]
 B -->|Ciphertext| D[Pinata IPFS]
 A --> E[Patient signer]
 E -->|Transaction| F[Arbitrum Sepolia]
 B -->|RPC verification| F
 G[Reviewer tab] --> H[Memory only]
```

The reviewer entry runs independently after download. Switching roles in this tab is a teaching aid. It cannot demonstrate server authorization by itself.

### Figure 2. UML sequence for an authorized read

```mermaid
sequenceDiagram
 actor Doctor
 participant API
 participant Policy
 participant Storage
 Doctor->>API: Request record with session
 API->>Policy: Check identity, owner and permission
 alt Valid authorization
 Policy-->>API: Permit
 API->>Storage: Fetch encrypted object
 Storage-->>API: Ciphertext and tag
 API-->>Doctor: Send after successful authentication of bytes
 else Missing permission
 API-->>Doctor: Deny without returning document
 end
```

### Figure 3. Level 1 data flow

```mermaid
flowchart TD
 P[Patient] -->|File over HTTPS| U([1 Encrypt])
 U -->|Encrypted object| I[(IPFS)]
 U -->|CID and wrapped key| M[(Metadata)]
 P -->|Signed intent| C([2 Verify consent])
 C -->|Verified state| M
 D[Doctor] -->|Record ID| R([3 Authorize and read])
 M -->|Owner and grant| R
 I -->|Ciphertext| R
 R -->|Permitted content or denial| D
 R --> L[(Audit)]
```

### Figure 4. Core entity relationships

```mermaid
erDiagram
 USERS ||--o{ RECORDS : owns
 USERS ||--o{ SESSIONS : opens
 USERS ||--o{ PASSWORD_RESET_TOKENS : requests
 USERS ||--o{ CHAIN_OPERATIONS : initiates
 USERS o|--o{ CHAIN_OPERATIONS : provider
 USERS ||..o{ ACCESS_PERMISSIONS : patient_wallet
 USERS ||..o{ ACCESS_PERMISSIONS : provider_wallet
```

Solid associations represent foreign keys. Dotted associations are logical wallet lookups. The unique patient and provider address pair prevents duplicate permission rows. A unique transaction hash identifies a submitted operation. Storage uploads track staged objects separately. Audit events describe activity. The public key registry and development key store are distinct from the production file-key hierarchy. See the [schema](../../backend/src/database/001-schema.sql) for column definitions and deletion behavior.

## 4. Document protection and consent

### Figure 5. Encryption and recovery

```mermaid
flowchart LR
 A[Fresh file key] --> B[AES-256-GCM]
 C[Document] --> B
 B --> D[Ciphertext, IV and tag]
 D --> E[IPFS]
 A --> F[Wrap under master key]
 F --> G[Database]
 E --> H[Authorized recovery]
 G --> H
 H --> I[Verify tag before release]
```

The server sees plaintext in memory. It generates a file key and encrypts before upload. Pinata receives an encoded encrypted envelope. Read-back checks guard against saving a bad reference. The database holds the content identifier, provider and wrapped key. With permission, the server unwraps the key and verifies the GCM tag on retrieval. A CID identifies bytes but grants no decryption rights. Neither the database nor a list of CIDs is sufficient for restoration. RSA-OAEP is measured separately for key exchange. The hosted file path uses server master-key wrapping.

### Figure 6. Patient transaction lifecycle

```mermaid
flowchart TD
 A[Prepare operation] --> B[Patient signs]
 B --> C[Journal transaction hash]
 C --> D{Expected chain, signer, contract, call and event?}
 D -->|No| E[Reject]
 D -->|Yes| F{Successful canonical finalized receipt?}
 F -->|Pending| G[Resume same hash]
 G --> D
 F -->|Reverted| E
 F -->|Yes| H[Apply once]
```

A signing rejection leaves no successful grant. For a submitted transaction, temporary RPC failure leaves the outcome uncertain. The operation journal allows a later check of the same hash. This matters because a database rollback cannot undo an external transaction. Finality reduces reorganization risk at the cost of waiting. An interrupted upload may leave encrypted bytes without a confirmed record. Reconcile the upload and chain journals with the record list before considering any cleanup.

## 5. Evaluation method and results

The primary experiment uses patients A and B and doctors X and Y. For each read, identify the record owner and requesting wallet, compare the access decision with the expected matrix and check the recovered bytes on allowed reads. Repeating after a restart tests the database, key configuration and object availability together.

| Observation | A to X | A to Y | B to X | B to Y |
|---|---|---|---|---|
| Both grants confirmed | Allow | Deny | Deny | Allow |
| A revokes X | Deny | Deny | Deny | Allow |
| Recovery | Deny | Deny | Deny | Allow |

The [acceptance record](acceptance.md) links all five finalized transactions and distinguishes direct receipt checks from the operator's authenticated recovery test. One positive and three negative results after revocation rule out a simple blanket denial. Four pairings cannot cover all role combinations, race conditions or malicious clients.

### Local performance experiment

The [archived run](../../benchmarks/local.json) used revision 8824238, Linux x64, AMD EPYC 7763 with a two-CPU quota, 8 GiB RAM, Node 24.22.3, Kubo 0.43.2, PostgreSQL 17.12, SQLite 3.54.1 and Hardhat 2.30.0. Three warm-ups preceded measured runs. Median describes the middle observation. Nearest-rank p95 is observation 24 of 25 or 95 of 100 after sorting. For concurrent reads the sample counts individual responses.

#### Cryptography and local IPFS

| Operation | n | Median | p95 | Unit |
|---|---:|---:|---:|---|
| encrypt 5120 KiB | 25 | 4.43 | 50.797 | ms |
| decrypt 5120 KiB | 25 | 4.582 | 53.498 | ms |
| encrypt 1 KiB | 25 | 0.077 | 0.178 | ms |
| decrypt 1 KiB | 25 | 0.022 | 0.122 | ms |
| encrypt 64 KiB | 25 | 0.052 | 0.485 | ms |
| decrypt 64 KiB | 25 | 0.042 | 0.269 | ms |
| encrypt 1024 KiB | 25 | 0.603 | 11.238 | ms |
| decrypt 1024 KiB | 25 | 0.607 | 10.076 | ms |
| wrap | 25 | 0.114 | 0.255 | ms |
| unwrap | 25 | 1.373 | 3.894 | ms |
| Kubo upload | 25 | 12.147 | 23.38 | ms |
| Kubo retrieval | 25 | 2.031 | 5.357 | ms |

#### Database and authenticated reads

| Operation | n | Median | p95 | Unit |
|---|---:|---:|---:|---|
| sqlite query | 25 | 0.272 | 1.614 | ms |
| sqlite serial | 25 | 9.636 | 20.423 | ms |
| sqlite four | 100 | 32.735 | 57.125 | ms |
| postgres query | 25 | 2.609 | 6.168 | ms |
| postgres serial | 25 | 19.96 | 47.567 | ms |
| postgres four | 100 | 98.486 | 128.933 | ms |

#### Local contract calls

| Operation | n | Median | p95 | Unit |
|---|---:|---:|---:|---|
| Patient | 25 | 5.278 | 23.983 | ms |
| Patient gas | 25 | 45011 | 45011 | gas |
| Doctor | 25 | 5.981 | 11.859 | ms |
| Doctor gas | 25 | 44967 | 44967 | gas |
| Hospital | 25 | 6.201 | 23.112 | ms |
| Hospital gas | 25 | 45011 | 45011 | gas |
| Record | 25 | 6.038 | 13.878 | ms |
| Record gas | 25 | 251482 | 251482 | gas |
| Grant | 25 | 5.402 | 23.846 | ms |
| Grant gas | 25 | 50429 | 50429 | gas |
| Allowed | 25 | 2.193 | 12.527 | ms |
| Denied | 25 | 2.021 | 12.862 | ms |
| Revoke | 25 | 6.194 | 16.589 | ms |
| Revoke gas | 25 | 26254 | 26254 | gas |
| Revoked | 25 | 2.724 | 5.941 | ms |

### Interpreting the comparisons

![Figure 7. Encryption, key exchange and IPFS](../../benchmarks/crypto.png)

At 5 MiB, encryption took 4.43 ms at the median but 50.80 ms at p95. A demonstration sized only from typical times would underestimate variability. Kubo upload includes a verification read. A subsequent retrieval may use a warm cache. These measurements cannot predict Pinata gateway latency.

![Figure 8. Database reads and API responses](../../benchmarks/database.png)

With four simultaneous reads, the SQLite API median increased from 9.64 to 32.74 ms and PostgreSQL from 19.96 to 98.49 ms. The adapter serializes work. The experiment mixes HTTP, session validation and data access. It cannot rank database engines in general. PostgreSQL was chosen for durable hosted storage even though this local workload was slower.

![Figure 9. Gas consumed on Hardhat](../../benchmarks/gas.png)

A first record consumed 251,482 gas, almost five times a grant at 50,429. Writing record information involves more persistent state than toggling a permission. Gas units measure execution work. A financial comparison would require contemporaneous network fees and equivalent transactions on both networks.

![Figure 10. Local receipt and policy queries](../../benchmarks/chain.png)

A local grant reached an auto-mined receipt in 5.40 ms at the median. Public finality involves additional settlement time. The live run encountered intermittent connection resets and service errors. Saved hashes allowed continuation. No public finality percentile was inferred from these observations.

## 6. Security evaluation and limitations

The threat model includes an authenticated doctor requesting another patient's record, a client presenting a false receipt, corrupted storage and interrupted writes. Each requires a different control. Ownership checks constrain reads. Signer and event validation constrain writes. A failed authentication tag blocks release. Persistent journals support reconciliation. Tests do not exclude unknown defects.

A compromised application host or master key can expose content. IPFS copies may outlive pinning. Public CIDs, wallet relationships and timestamps can allow correlation, even with encrypted files. A doctor can retain plaintext obtained while authorized. The application cannot guarantee erasure. No medical privacy compliance assessment was conducted.

An unresolved MetaMask warning prevents recommending interactive wallet connection on this domain. The public reviewer stays separate from the signing workflow. The independent harness demonstrates contract behavior without resolving that warning. See the acceptance record for scope and response.

## 7. Conclusion and further work

The strongest finding is the surviving second grant after the first revocation and restart. It tests availability and isolation together. The evidence supports the narrow claim that the tested patient-specific workflow recovered correctly. A stronger evaluation would include independent security review, explicit wallet-warning resolution, recovery exercises with key rotation, larger controlled loads and multiple public finality samples. A clinical pilot would additionally require identity governance, consent policy, data minimization and formal review of whether public metadata is acceptable.

## References

1. A. Azaria, A. Ekblaw, T. Vieira and A. Lippman (2016). [MedRec. Using Blockchain for Medical Data Access and Permission Management](https://doi.org/10.1109/OBD.2016.11). IEEE Open and Big Data, pp. 25–30.
2. P. Zhang, J. White, D. C. Schmidt, G. Lenz and S. T. Rosenbloom (2018). [FHIRChain. Applying Blockchain to Securely and Scalably Share Clinical Data](https://doi.org/10.1016/j.csbj.2018.07.004). Computational and Structural Biotechnology Journal 16, pp. 267–278.
3. M. Dworkin (2007). [Recommendation for Block Cipher Modes of Operation. Galois/Counter Mode (GCM) and GMAC](https://doi.org/10.6028/NIST.SP.800-38D). NIST SP 800-38D.
4. A. Biryukov, D. Dinu, D. Khovratovich and S. Josefsson (2021). [Argon2 Memory-Hard Function for Password Hashing and Proof-of-Work Applications](https://www.rfc-editor.org/rfc/rfc9106). RFC 9106.
