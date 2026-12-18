# Arbitrum Sepolia test guide

Use synthetic files, fake accounts and disposable wallets only. The commands below separate local validation, public read-only checks and a future opt-in deployment. No public application contract address is bundled.

## Network and cost

[Arbitrum chain information and faucet list](https://docs.arbitrum.io/chain-info) identifies the Nitro rollup on Ethereum Sepolia. Check these values before accepting a wallet prompt.

| Setting | Value |
| --- | --- |
| Network | Arbitrum Sepolia |
| Chain ID | 421614 (0x66eee) |
| Gas | Test ETH |
| Public HTTPS RPC | https://sepolia-rollup.arbitrum.io/rpc |
| Explorer | https://sepolia.arbiscan.io |

Use the free public endpoint. It can throttle, time out or lack historical data. Do not enable paid fallback. Use a new browser profile with a fresh test-only MetaMask wallet and separate addresses for patients A and B and doctors A and B. Add a separate hospital test account if needed. Keep the deployment signer separate from all of these. Never reuse public Hardhat keys, personal accounts, seeds or mainnet balances.

1. Enable test networks in MetaMask. Add or switch to Arbitrum Sepolia and verify every value above. The application also requests a switch, offers to add an unknown chain and checks the result.
2. Use a free **Arbitrum Sepolia** faucet from the official list, for example the [faucet aggregator](https://arbitrum.faucet.dev/) or [Alchemy faucet](https://www.alchemy.com/faucets/arbitrum-sepolia). Supply only a public test address for funding. Eligibility and availability vary. Skip providers requiring payment, mainnet holdings, wallet secrets or a paid RPC account. Stop if none is free.
3. Check the test balance on the correct network before each role registration and patient transaction. Never buy or bridge funds. Do not enter any key in the application, chat, shell history, build variables or Git.

## Validate without a wallet

Use Node 24. Install dependencies with npm ci in backend, frontend and blockchain separately. In blockchain run

```sh
npx hardhat compile
node scripts/contractSpec.js
npm test
npm run test:integration
npm run test:finality
npm run check:sepolia
```

The integration suites sign real transactions on loopback Hardhat. The finality suite uses test chain ID 421614 with simulated head lag, reorganization and outage. It does not emulate the Nitro sequencer, fee calculation or parent-chain settlement. The last command alone contacts the public chain and reads the chain ID and latest and finalized blocks. Run npm run test:network in frontend for wallet protocol tests. See [database testing](database.md) for isolated PostgreSQL fixtures. Run SQLite and PostgreSQL backend suites serially as some tests share fixed ports.

## Future deployment with explicit approval

1. Use an isolated shell in blockchain. Remove old CONTRACT_ADDRESS and DEPLOYMENT_TX_HASH settings for a **new** deployment only. Check previous deployments first. The previous generic RPC_URL and PRIVATE_KEY deployment slot is retired. The deploy helper supports only Hardhat and Arbitrum Sepolia.
2. Inject ARBITRUM_SEPOLIA_DEPLOYER_KEY securely into this process from a local secret manager for the disposable test signer. Set CONFIRM_TESTNET_DEPLOY=421614 for this one invocation of `npm run deploy:sepolia`. Remove both variables immediately afterwards. Neither application needs these variables.
3. Save the printed public CONTRACT_ADDRESS and DEPLOYMENT_TX_HASH in the ignored blockchain/.env. If interrupted, find the contract creation in the deployer's explorer history and check its nonce before doing anything else. **Never automatically redeploy.**
4. Run `npm run verify:deployment` from blockchain. It checks the chain, creation transaction, sender and nonce-derived address, receipt, canonical block, compiled creation and runtime bytecode, both ABI specifications and finality. Compare the reported sender to your dedicated signer. Exit 2 means mined but waiting for finality. Repeat verification later. Any other nonzero result requires investigation. Proceed only after canonical verification succeeds.
5. Optional public source publication is separate. With explicit approval and a free ETHERSCAN_API_KEY, run `npx hardhat verify --network arbitrumSepolia <address>` using the same checkout and compiler. Skip if unavailable for free. This is unnecessary for local bytecode verification.

## Configure the application after verification

Use a separate synthetic database per chain and deployment. Preserve the original database, encryption keys and IPFS objects together. See [database recovery](database.md) and [encrypted storage](encrypted-storage.md). Choose a fresh DB_PATH for local SQLite or a separate DATABASE_URL for PostgreSQL. In backend/.env configure

```dotenv
ENABLE_MOCK_BLOCKCHAIN=false
CHAIN_ID=421614
RPC_URL=https://sepolia-rollup.arbitrum.io/rpc
CONTRACT_ADDRESS=<verified address>
DEPLOYMENT_TX_HASH=<verified creation transaction hash>
```

In frontend/.env configure only public chain values alongside the usual API URL

```dotenv
VITE_CHAIN_ID=421614
VITE_CONTRACT_ADDRESS=<same verified address>
```

Restart the API and restart Vite or rebuild the frontend. Leave ISOLATED_TEST and FIXTURE_CHAIN_ID unset. For local alternatives follow the [Hardhat and explicit mock instructions](../README.md). Never resolve a network error by switching the same database to simulation.

## Consent and recovery

- Select the correct account before linking each user. Approve the sign-in challenge and matching role transaction. Linking checks a mined registration. Wait for finalized roles before preparing records or consent. If interrupted, check the wallet and use Verify wallet role. Historical role checks require access to past contract state.
- Have each patient upload a different synthetic file and grant only their own doctor access. Check both permitted and cross-patient downloads. Revoke A, verify A's doctor loses access and B's doctor retains it. Check the transaction links against the wallet, contract, method and events. The application only links confirmed public journal entries.
- A sequencer receipt can precede [parent-chain finality](https://docs.arbitrum.io/how-arbitrum-works/reference/finality-and-reorgs). The API waits for the RPC finalized block, rechecks canonical receipts and compares consent at finalized and latest state. A visible revoke blocks reads while waiting. Finality can take many minutes. This relies on the RPC's view of the chain.
- After a timeout, dropped response or restart, use **Check transaction**. The API also checks open operations on startup. Use **Check wallet hash** with the public transaction hash from wallet activity if needed. A missing hash alone does not prove a transaction was dropped. Only cancel an unsigned request if you never signed. For insufficient test ETH, obtain free test funds first.
- For a stuck transaction use wallet speed-up with identical intent and nonce, or wallet cancellation if supported. Wait for finality. A vanished original can be replaced only after verification. Reverted or unrelated replacements cannot publish consent. An orphaned receipt stays unconfirmed. Do not resend a new transaction while the original is unresolved.
- Automatic public log searches cover at most 12 pages of 2,000 blocks. Reconcile promptly. If the wallet hash does not resolve an old operation, preserve the journal and review the canonical event history before retrying. Do not delete rows, force confirmation or discard encrypted uploads. Wrong chain, mismatched deployment, unavailable historical data and RPC failure must be resolved before continuing.

## Privacy and rollback

Public calldata and events reveal wallet addresses, roles, CIDs, times, transaction ordering and relationships. Anyone can correlate these or retain encrypted IPFS bytes. Encryption does not hide these associations. Revocation restricts future application retrieval. It cannot erase blockchain history, recalled keys, downloaded files or copies held by others. Never use personal or clinical data.

To roll back, stop writes, record unresolved hashes, back up the database, key material and encrypted storage separately and stop the services. Revert the Phase 6 commit on enhancement/cloud-deployment, restore the Phase 5 configuration and matching local database and rebuild the frontend. Recheck patient ownership and doctor access before resuming. Keep testnet data isolated for reconciliation. A Git revert cannot undo a broadcast transaction or remove a public contract.
