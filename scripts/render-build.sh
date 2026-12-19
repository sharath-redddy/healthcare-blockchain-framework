#!/usr/bin/env bash
set -euo pipefail
[[ "$CHAIN_ID" == 421614 && "$CONTRACT_ADDRESS" =~ ^0x[0-9a-fA-F]{40}$ && ! "$CONTRACT_ADDRESS" =~ ^0x0+$ ]]
unset DATABASE_URL MASTER_ENCRYPTION_KEY REGISTRATION_CODE PINATA_JWT ADMIN_BOOTSTRAP_TOKEN
(cd backend && npm ci --omit=dev --no-audit)
cd frontend
npm ci --include=dev --no-audit
VITE_HOSTED=true VITE_CHAIN_ID=421614 VITE_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" npm run build
node offline.mjs
printf '%s' "$CONTRACT_ADDRESS" > dist/deployed-contract
