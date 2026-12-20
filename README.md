# A Patient-Centric Blockchain-Based Framework with Layer-2 Integration for Secure and Scalable Healthcare Data Management

A patient can share encrypted records with a doctor and later withdraw access. This academic prototype tests whether another patient's records and permissions remain independent through that change and a server restart.

[Open the hosted application](https://healthcare-academic-demo-79kr.onrender.com/) · [Start Reviewer Demo](https://healthcare-academic-demo-79kr.onrender.com/reviewer.html) · [Save the offline edition](https://healthcare-academic-demo-79kr.onrender.com/reviewer-offline.html)

**Synthetic data only.** Use the reviewer for assessment. It needs no login, funds or wallet. A high-risk MetaMask connection alert remains unresolved on the hosted origin. Cancel warnings and leave the wallet disconnected. Never enter a recovery phrase, use mainnet or upload patient information.

## Try the core experiment

1. In Reviewer Demo, encrypt a sample note as Mira. Try reading it as Dr. Reed before granting access.
2. As Mira, grant Dr. Reed access. Read Mira's note as Dr. Reed and try Noah's private record.
3. Revoke as Mira, repeat the read and check the read-only administrator summary. Reset to clear this tab.

The reviewer uses browser encryption and simulated events. The hosted backend uses PostgreSQL, encrypted Pinata objects and patient-signed Arbitrum Sepolia transactions. Revocation controls future application reads. It cannot recall downloaded copies.

## Run locally

Use Node 24 and a clean checkout of `enhancement/cloud-deployment`. In separate terminals run the following from the repository root.

```sh
cd backend
npm ci
# Copy .env.example to .env in this folder only.
# Set IPFS_PROVIDER=mock and ENABLE_MOCK_BLOCKCHAIN=true for offline simulation.
# Leave DATABASE_URL unset. Generate a private 32-byte hex master key once
# in a password manager and store it as MASTER_ENCRYPTION_KEY in .env.
npm start
```

```sh
cd frontend
npm ci
npm run dev
```

Open the local URL Vite prints. The backend defaults to port 4000 and SQLite. Keep the key and local storage across restarts. The reviewer can run independently of the API. See [database options](docs/database.md), [Kubo and Pinata](docs/encrypted-storage.md) and [Hardhat and Sepolia](docs/arbitrum-sepolia.md) before switching providers.

## Reproduce and review

Use a disposable checkout with no real secrets or databases. Install dependencies with npm ci in all three packages. The [workflow](.github/workflows/) provisions PostgreSQL and Kubo and runs the full regression suite. For a fast local check run `npm test` in blockchain, then `npm run lint` and `npm run build` in frontend. Public-network validation is separate from CI.

- [Academic report, diagrams and evidence](docs/handover/report.md) · [editable Word report](docs/handover/report.docx) · [PDF](docs/handover/report.pdf)
- [Presentation outline](docs/handover/defense.md) · [Viva, scripts and operations manual](docs/handover/guide.md)
- [Local measurements and charts](benchmarks/README.md) · [Raw observations](benchmarks/local.json)
- [Acceptance record](docs/handover/acceptance.md) · [Actions](https://github.com/sharath-redddy/healthcare-blockchain-framework/actions)
- [Deployment](docs/render-free.md) · [Restart verification](docs/live-recovery.md) · [Reviewer limits](docs/reviewer-demo.md)

The validated application revision is [33ff5b0](https://github.com/sharath-redddy/healthcare-blockchain-framework/commit/33ff5b01c751a0a712721d0abafb0d57591ae660). Documentation changes do not change the deployed code. The free infrastructure can sleep or suspend. This prototype has no clinical certification or uptime guarantee.
