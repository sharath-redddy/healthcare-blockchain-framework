# Encrypted storage and recovery

Use synthetic documents only. The API receives the file over an authenticated connection, encrypts it with AES-256-GCM in memory and wraps the file key under the server master key. Only ciphertext, its IV and authentication tag go into storage. Pinata uses a JSON envelope with a single base64 field, `encryptedV1`. The upload filename is a random UUID. Original filenames stay in the application database and may appear in the local audit log. Public IPFS exposes ciphertext, size, timing and CIDs. Anyone who knows a CID may copy the encrypted bytes. Revocation blocks future application decryption and cannot recall previously obtained copies.

## Choose a provider

Set one `IPFS_PROVIDER` in the ignored `backend/.env` and restart the API. Never put secrets in frontend variables, terminal arguments, screenshots or Git.

| Provider | Configuration | Behavior |
| --- | --- | --- |
| `mock` | Explicit development demo | Writes under `backend/storage/mock-ipfs`. The UI labels mock data. |
| `kubo` | Local daemon with API at `http://127.0.0.1:5001` and gateway at `http://127.0.0.1:8080` | Pins binary encrypted files. Keep the daemon repository persistent and its RPC private. |
| `pinata` | JWT and gateway below | Uploads encrypted JSON to public IPFS and checks the gateway bytes before returning success. |

For compatibility, an absent provider in local development defaults to labelled mock storage. Production and Render reject missing or mock providers. Unknown values are invalid. There is no fallback to a different provider on errors. Existing records use their saved provider, so keep any old gateway configuration, Kubo repository and mock files available. Older binary Pinata objects remain readable if the gateway serves them. A new provider selection does not migrate old data.

## Pinata Free only

Check the [pricing table](https://pinata.cloud/pricing) and [official limits](https://docs.pinata.cloud/account-management/limits) again before activation. The reviewed Free plan lists $0 per month, 1 GB storage, 500 files, 10 GB bandwidth, 10,000 requests, one gateway and 60 API requests per minute. Some API routes have lower limits. Pinata restricts binary files on a case-by-case basis. This application uploads JSON files through the [v3 multipart API](https://docs.pinata.cloud/files/uploading-files). The separate pinJSONToIPFS limit does not describe this endpoint. Live acceptance and gateway availability depend on the account.

1. Confirm the dashboard says **Free**, with spare file, storage, bandwidth and request allowances. Do not enable billing, overages, upgrades or add-ons. Stop if payment is required. The local confirmation flag is an operator acknowledgement. It does not query your plan or guarantee quota.
2. Use your included dedicated gateway for public IPFS reads. Copy its HTTPS origin. Create a [restricted API key](https://docs.pinata.cloud/account-management/api-keys) with file upload permission (`org:files:write`). Do not grant admin access. The gateway must serve your public pins without the upload token.
3. Use a private editor to configure the backend. Replace the placeholders only in the ignored file or a server secret store. On Linux restrict the file to its owner with `chmod 600 backend/.env`.

```ini
IPFS_PROVIDER=pinata
PINATA_FREE_PLAN_CONFIRMED=true
PINATA_GATEWAY_URL=https://<your-gateway>.mypinata.cloud
PINATA_JWT=<restricted JWT>
```

4. From `backend/` run `npm ci` and then `npm run storage:live` once. This explicit probe uses a disposable key, one synthetic pin, a read-back and a second read with authenticated decryption. It accepts no file input. Keep the printed random name private for identifying the test pin. Review the dashboard before repeating the probe. It never unpins automatically. If it fails, check configuration, quota and gateway access before retrying.
5. Start the API with your original encryption key and SQLite database. An API restart checks wrapped keys, including pending uploads. Do not replace keys to resolve startup errors.

Base64 adds about one third to the encrypted size. A 5 MiB input uses roughly 6.7 MiB before IPFS overhead. Verification consumes gateway requests and bandwidth. Check actual dashboard usage frequently and pause writes before any limit. Free service availability and retention are not guaranteed. Keep independent encrypted backups.

## Failures and recovery

Writes have one 30-second attempt. Repeating an uncertain write can create orphaned pins. Reads have up to three 10-second attempts with bounded backoff per endpoint. Missing objects are terminal except during initial read-back. Authorization and quota errors stop immediately. The server suppresses upstream details and rejects invalid CIDs, mismatched upload read-backs and failed GCM authentication. Temporary gateway failures can leave an uploaded object without a published record.

Back up SQLite consistently using SQLite backup tooling or a stopped API with its WAL included. Preserve encrypted files, previous master keys and the active master key separately. Restore these together with the original provider configuration and chain history. Start the API, check pending transactions in the patient portal and verify an authorized synthetic retrieval. A CID alone cannot restore a lost wrapped key or metadata.

Run `npm run storage:review` from `backend/` against the intended `DB_PATH`. This private report lists unresolved uploads older than 24 hours. It excludes linked records, previously confirmed journal entries and outstanding or confirmed on-chain registrations with matching CIDs. A missing CID can mean a lost reply or a failed upload. Match the journal UUID to the provider filename. Review other databases, backups and chain history before classifying an orphan. Never delete a confirmed, shared, pending or uncertain object. The application performs no automatic deletion. Unpinning cannot guarantee erasure across IPFS.

## Repeatable local tests

- In `backend/`, run `npm test`, then `npm run test:storage` for offline provider and journal checks.
- With both packages installed, run `npm run test:storage` from `blockchain/` for real local Hardhat transactions and a simulated Pinata API. This test uses isolated temporary storage and never needs a live JWT.
- Run `npm run test:integration` in `blockchain/` with mock storage, then repeat with `INTEGRATION_KUBO=true` and a local offline Kubo daemon. Run `node src/tests/realIpfsAndWallet.test.js` from `backend/` for the Kubo and wallet suite.
- Only the separate `storage:live` probe uses a real Pinata account. No live credentials belong in CI.

## Rollback

Pause writes and preserve the database, journal, encrypted objects, chain history and keys. For a provider-only rollback, switch new writes to Kubo and keep the gateway setting for existing pins. For a code rollback on the enhancement branch, revert the Phase 4 commit and reinstall dependencies. Phase 3 cannot decode new Pinata JSON envelopes. Use a matched pre-Phase 4 snapshot in isolation or keep a Phase 4 reader available for newer records. Do not delete later records or unpin files as part of rollback.
