# Academic deployment runbook

Only synthetic data and disposable wallets are allowed. The Blueprint describes one public web service. It does not create accounts or verify a deployment. Keep the service unpublished until the provider checks below pass. Keep the original SQLite database and all existing accounts separate.

## Cost controls and limits

Use a new free workspace with no payment method, automatic billing or paid resources. Stop if any provider requires a payment or card authorization. Verify current quotas in each dashboard before provisioning and at least monthly for three months.

- [Render Free](https://render.com/docs/free) shares 750 instance hours per workspace per calendar month. One service uses at most 744 hours in a 31-day month under normal operation. It sleeps after 15 minutes without inbound traffic. Expect cold starts, redeploy interruptions, ephemeral local storage, bandwidth and build quotas. Exhaustion can suspend service. Never use scheduled keep-alive traffic. The 30-day Render database is excluded.
- [Neon Free](https://neon.com/pricing) lists 100 CU-hours per project per month, 1 GB database storage per project and 5 GB public transfer per project. At 0.25 CU that is about 400 active hours per month. Retain auto-suspend. Health checks use no database queries.
- [Pinata Free](https://pinata.cloud/pricing) lists 1 GB storage, 500 files, 10 GB bandwidth, 10,000 requests and one gateway. Allow for encoding and upload verification reads. Keep well below the limits and stop uploads before exhaustion. Public IPFS objects can remain available after unpinning.
- [Arbitrum Sepolia](arbitrum-sepolia.md) uses only free test ETH and the public RPC. No mainnet, personal accounts or paid gateways. Public metadata remains visible after revocation.

These limits support intermittent coursework. They do not guarantee three months of uninterrupted availability. Use the offline reviewer during outages.

## Provision in order

1. **Neon** — In an explicitly Free organization, create a separate project and empty database named `healthcare_demo`. Use the direct host for the first migration. In a private shell inject DATABASE_URL and CONFIRM_EMPTY_NEON_HOST (the exact hostname) from a secret manager. Run `node backend/src/scripts/neonCheck.js` once. It requires verified TLS, checks that public contains no relations and confirms the schema after reconnect and replay. If interrupted, inspect the schema before retrying. Never reset a database to make the check pass. Use a dedicated role and the matching TLS-enabled URL for the service.
2. **Pinata** — Follow [encrypted storage](encrypted-storage.md) with the minimum upload permission, a dedicated gateway and a synthetic verification object. Use the live test only after free quota and authorization are confirmed. Confirm upload, read-back, decryption and the dashboard object.
3. **Arbitrum** — Follow the [testnet guide](arbitrum-sepolia.md). Verify the finalized deployment independently. Record the exact public address and creation hash. No signing key belongs in Render or GitHub.
4. **Secrets** — In a private password manager generate separate random 32-byte values encoded as 64 hexadecimal characters for MASTER_ENCRYPTION_KEY and REGISTRATION_CODE. Back up the master key offline before any writes. Never regenerate it during restart or rollback. The code gates hosted registration only. Give reviewers the public Reviewer Demo instead. Keep admin provisioning private. Do not configure ADMIN_BOOTSTRAP_TOKEN or any deployer key.
5. **Render** — Select the enhancement/cloud-deployment branch and root render.yaml. Confirm one Free Node web service with manual deployments and no extras. Enter unsynced values only in the secret settings. Set PINATA_FREE_PLAN_CONFIRMED to true only for the verified Free plan. Confirm the latest green commit and the address and hash before approving deployment. Build and runtime must use identical address text. Save the assigned HTTPS origin. Never copy a personal .env into the service.

The Render entry point serves only the frontend build, approved SPA paths, health endpoint and existing API. It requires verified network configuration, production cookies, the assigned HTTPS origin and the hosted database. The process listens on the platform port. The rate limiter retains conservative per-socket limits, so visitors behind the same proxy can share a limit. Public API registration needs a private invitation. The API cannot tell whether a document is fictional. Restrict invitations to trusted academic users. Existing localhost development has no invitation requirement.

## Acceptance and fallback

Verify /healthz, the landing page, deep links, rejection of cross-origin requests, wrong invitations and unauthorized API calls, Secure and HttpOnly cookies, logout and the three reviewer roles. Run the two-patient, two-doctor consent matrix with new synthetic records and dedicated wallets. Compare receipts with Arbiscan. Restart the service and verify recovered sessions, records, permissions and decrypted synthetic content. Keep timings for cold and warm requests separate using [the live probe instructions](../benchmarks/README.md). Record observed limitations without extrapolating availability.

Save **Save offline demo** before the presentation. To create the file without any deployment, run `npm ci` and `node offline.mjs` inside frontend. Open dist/reviewer-offline.html in a current browser that permits local files. The file includes its own code and styles, uses no API or external fonts and requires no wallet. Only the synthetic reviewer is available offline. Refresh clears the session.

## Rollback

Suspend the service and pause writes. Preserve the exact database, original master key, provider data and pending transaction hashes. Restore a previously verified build and matching configuration only if they support this deployment. For the first release keep Render suspended and revert the Phase 9 commit on enhancement/cloud-deployment to return to the Phase 8 local workflow. Never run the personal SQLite migration or point the baseline at the hosted database. A code rollback cannot erase public transaction history or recover a lost encryption key.
