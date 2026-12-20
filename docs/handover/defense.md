# Oral defense outline

## 1. Patient-controlled access to encrypted healthcare records

Can one patient revoke a doctor’s access while another patient’s grant stays active?

Two patients\
Two doctors\
Five verified writes\
Academic prototype   /   Layer 2 healthcare data management   /   33ff5b0

## 2. A doctor’s role alone cannot authorize a read

Two patients share a clinic. Each chooses a different doctor. A role check alone would let either doctor read both files.

Identify\
Verify the account and its linked wallet.\
Authorize\
Check the owner and the exact doctor together.\
Enforce\
Release plaintext only after permission and integrity checks.\
Research context   /   MedRec (2016) and FHIRChain (2018)

## 3. Each system holds a different part of the record

The patient signs the transaction. The application server remains trusted with plaintext and keys.

Neon\
Accounts, sessions, wrapped file keys and journals\
Pinata\
Encrypted file bytes addressed by a content ID\
Arbitrum Sepolia\
Public record references and consent events\
React portal   →   Node.js API on Render   →   storage and chain checks

## 4. How one encrypted file returns to its owner

A database backup alone cannot recover the document.

01   Encrypt\
The server encrypts the upload with a fresh file key and AES-256-GCM.\
02   Store\
IPFS receives ciphertext. The database stores the CID and wrapped key.\
03   Recover\
Check access, unwrap the key and verify the tag before releasing bytes.\
Security boundary   /   The server can see plaintext. The public store receives encrypted bytes.

## 5. A submitted transaction can still fail

The backend waits for evidence before it changes an access decision.

Patient signs\
The wallet submits a call to the configured test contract.\
Server verifies\
Match chain, sender, contract, method, parameters and event.\
Journal resolves\
Apply once after finality. Resume an uncertain hash instead of resending.\
Arbitrum Sepolia   /   Chain 421614   /   HealthcareRecords.sol

## 6. One revocation changed only one pairing

The second doctor’s successful read rules out blanket denial.

Before revocation A–X and B–Y pass. Afterwards B–Y alone passes.\
Public receipt checks and operator recovery   /   Five finalized events   /   Synthetic documents

## 7. Recovery preserved the consent decision

The recovery check tested whether the system could still serve the right bytes after a restart.

Identity\
Four synthetic logins and independent wallet links passed.\
Content\
Authorized reads recovered the original synthetic bytes.\
Isolation\
Doctor X remained denied. Doctor Y retained access to Patient B.\
Phase 9 restart and Phase 10 operator repeat   /   No new chain writes during recovery

## 8. Concurrent reads took longer in this setup

Median authenticated API response time in milliseconds. Each parallel round issued four reads.

SQLite serial 9.64 ms and four-way 32.74 ms. PostgreSQL serial 19.96 ms and four-way 98.49 ms.\
Local run 8824238   /   25 serial and 100 concurrent observations per engine   /   No cloud extrapolation

## 9. Storage and chain costs measure different work

A quick local receipt cannot predict public settlement time.

4.43 ms\
Median encryption time for a 5 MiB document. The p95 was 50.80 ms.\
12.15 ms\
Median local Kubo upload, including a verification read.\
251,482 gas\
First record on Hardhat. A grant used 50,429 gas.\
25 measured rounds   /   Raw samples in benchmarks/local.json   /   No mainnet fee claims

## 10. Demonstrate consent without a wallet

Open Reviewer Demo on the landing page. All roles and simulated events stay inside one browser tab.

Patient\
Encrypt a sample note as Mira and grant Dr. Reed access.\
Doctor\
Read Mira’s note, then test the denied request for Noah’s file.\
Administrator\
Revoke as Mira, retry as Dr. Reed and inspect the read-only activity view.\
Offline alternative   /   Save reviewer-offline.html before the session

## 11. The evidence has limits

Synthetic tests establish a narrow access-control result. Clinical use would require independent review.

Wallet warning\
A high-risk alert remains unresolved. Keep MetaMask disconnected.\
Privacy\
Public metadata persists. Revocation cannot erase downloaded copies.\
Availability\
Free services can sleep or hit quotas. Keep an offline copy ready.\
Operations   /   Review quotas weekly and test restoration monthly

## 12. The second grant survived

Patient A revoked Doctor X. Patient B’s doctor could still recover the correct document.

Next research step\
Independent wallet review\
Key rotation and load tests\
Evidence   /   docs/handover/report.md and acceptance.md   /   Synthetic data only
