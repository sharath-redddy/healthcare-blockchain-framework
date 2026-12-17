import { API_BASE_URL } from '../api/origin';
const EXPECTED_CHAIN_ID = import.meta.env.VITE_CHAIN_ID
  ? parseInt(import.meta.env.VITE_CHAIN_ID, 10)
  : 31337; // default: Hardhat local

const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || null;

import spec from '../constants/contract.json';
// MetaMask detection
// -----------------------------------------------------------------------

export function isMetaMaskInstalled() {
  return Boolean(window.ethereum && window.ethereum.isMetaMask);
}

/**
 * Returns the current connected accounts from MetaMask (without prompting).
 * Returns [] if MetaMask is not connected or not installed.
 */
export async function getConnectedAccounts() {
  if (!isMetaMaskInstalled()) return [];
  try {
    return await window.ethereum.request({ method: 'eth_accounts' });
  } catch {
    return [];
  }
}

/**
 * Requests the user to connect MetaMask accounts (prompts the popup).
 * Returns the first connected account address (lowercased), or throws.
 */
export async function connectWallet() {
  if (!isMetaMaskInstalled()) {
    throw new Error(
      'MetaMask is not installed. Install the MetaMask browser extension to continue.'
    );
  }
  const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
  if (!accounts || accounts.length === 0) {
    throw new Error('No accounts returned from MetaMask. Did you reject the connection?');
  }
  return accounts[0].toLowerCase();
}

// -----------------------------------------------------------------------
// Network management
// -----------------------------------------------------------------------

export async function getCurrentChainId() {
  if (!isMetaMaskInstalled()) return null;
  const hexId = await window.ethereum.request({ method: 'eth_chainId' });
  return parseInt(hexId, 16);
}

const KNOWN_NETWORKS = {
  31337: {
    chainId: '0x7a69',
    chainName: 'Hardhat Localhost',
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['http://127.0.0.1:8545'],
  },
  80002: {
    chainId: '0x13882',
    chainName: 'Polygon Amoy Testnet',
    nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
    rpcUrls: ['https://rpc-amoy.polygon.technology'],
    blockExplorerUrls: ['https://amoy.polygonscan.com'],
  },
  11155111: {
    chainId: '0xaa36a7',
    chainName: 'Sepolia Testnet',
    nativeCurrency: { name: 'SepoliaETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://rpc.sepolia.org'],
    blockExplorerUrls: ['https://sepolia.etherscan.io'],
  },
};

/**
 * Checks if MetaMask is on the expected chain (VITE_CHAIN_ID).
 * If not, prompts MetaMask to switch or automatically add the network.
 */
export async function ensureCorrectNetwork() {
  const chainId = await getCurrentChainId();
  if (chainId === EXPECTED_CHAIN_ID) return; // already correct

  const hexChainId = `0x${EXPECTED_CHAIN_ID.toString(16)}`;
  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexChainId }],
    });
  } catch (err) {
    // Error code 4902 = chain not added to MetaMask yet
    if (err.code === 4902 && KNOWN_NETWORKS[EXPECTED_CHAIN_ID]) {
      try {
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [KNOWN_NETWORKS[EXPECTED_CHAIN_ID]],
        });
        return;
      } catch (addErr) {
        throw new Error(`Failed to add network ${EXPECTED_CHAIN_ID} to MetaMask: ${addErr.message}`);
      }
    }
    if (err.code === 4902) {
      throw new Error(
        `Network with chain ID ${EXPECTED_CHAIN_ID} is not configured in MetaMask. ` +
          'Add the network manually or configure VITE_CHAIN_ID in frontend/.env.'
      );
    }
    throw new Error(`Failed to switch MetaMask to chain ID ${EXPECTED_CHAIN_ID}: ${err.message}`);
  }
}

// -----------------------------------------------------------------------
// Signed-challenge authentication
// -----------------------------------------------------------------------

/**
 * Performs the full signed-challenge authentication flow:
 *   1. Ensures MetaMask is connected (prompts if needed)
 *   2. Requests nonce/challenge from backend
 *   3. Asks MetaMask to sign the challenge message
 *   4. Sends signature to backend for verification
 *   5. Returns the backend-verified wallet address
 *
 * This is the ONLY correct way to get a trusted wallet address for
 * use in backend operations. Never trust a wallet address that has
 * not gone through this flow for security-sensitive operations.
 *
 * @returns {Promise<string>} Verified wallet address (checksummed)
 */
let pendingLink;
export function clearPendingLink() {
  pendingLink = null;
}

export async function proveWallet(address, purpose = 'link') {
  if (purpose === 'link' && pendingLink?.address === address.toLowerCase() && pendingLink.until > Date.now()) {
    pendingLink = null;
    return;
  }
  await getAuthenticatedWallet(address, purpose);
  pendingLink = null;
}

export async function getAuthenticatedWallet(expected, purpose = 'link') {
  const address = await connectWallet();
  if (expected && address.toLowerCase() !== expected.toLowerCase()) {
    throw new Error('Select the requested address in MetaMask to verify ownership.');
  }

  // Step 1: Get challenge from backend
  const challengeRes = await fetch(`${API_BASE_URL}/api/auth/challenge`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ purpose, walletAddress: address }),
  });

  if (!challengeRes.ok) {
    const err = await challengeRes.json().catch(() => ({}));
    throw new Error(err.error || `Failed to get auth challenge (HTTP ${challengeRes.status}).`);
  }

  const { message } = await challengeRes.json();

  // Step 2: MetaMask signs the challenge (personal_sign)
  // personal_sign is the safest signing method — it prepends EIP-191 prefix
  // "\x19Ethereum Signed Message:\n" to prevent hash collision attacks.
  let signature;
  try {
    signature = await window.ethereum.request({
      method: 'personal_sign',
      params: [message, address],
    });
  } catch (err) {
    if (err.code === 4001) {
      throw new Error('Authentication cancelled: you rejected the MetaMask signature request.');
    }
    throw new Error(`MetaMask signing failed: ${err.message}`);
  }

  // Step 3: Verify signature with backend
  const verifyRes = await fetch(`${API_BASE_URL}/api/auth/verify`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ purpose, walletAddress: address, signature }),
  });

  if (!verifyRes.ok) {
    const err = await verifyRes.json().catch(() => ({}));
    throw new Error(err.error || `Signature verification failed (HTTP ${verifyRes.status}).`);
  }

  const { walletAddress: verifiedAddress } = await verifyRes.json();
  pendingLink = { address: verifiedAddress.toLowerCase(), until: Date.now() + 30000 };
  return verifiedAddress;
}

// -----------------------------------------------------------------------
// Hardhat only. Both ends pin the network, deployment and compiled code.
async function signerContract(network, expected) {
  if (network.chainId !== 31337 || EXPECTED_CHAIN_ID !== network.chainId ||
      !CONTRACT_ADDRESS || CONTRACT_ADDRESS.toLowerCase() !== network.contract) {
    throw new Error('Check the local contract address and chain ID in both applications.');
  }
  const address = await connectWallet();
  if (address !== expected.toLowerCase()) throw new Error('Select your linked wallet in MetaMask.');
  if (await getCurrentChainId() !== network.chainId) throw new Error('Switch MetaMask to Hardhat Localhost.');
  const { BrowserProvider, Contract, keccak256 } = await import('ethers');
  const provider = new BrowserProvider(window.ethereum, network.chainId);
  const signer = await provider.getSigner(address);
  if (keccak256(await provider.getCode(network.contract)) !== spec.runtimeHash) {
    throw new Error('The deployed code does not match HealthcareRecords.');
  }
  return new Contract(network.contract, spec.abi, signer);
}

export async function ensureWalletRole(network, address, role = network.role) {
  if (network.mode === 'mock' || network.mode === 'offline') return;
  const contract = await signerContract(network, address);
  const [number, name] = { PATIENT: [1, 'Patient'], DOCTOR: [2, 'Doctor'], HOSPITAL_ADMIN: [3, 'Hospital'] }[role];
  const current = Number(await contract.getRole(address));
  if (current === number) return;
  if (current !== 0) throw new Error('The wallet has a different registered role.');
  const tx = await contract['register' + name]({ chainId: network.chainId });
  const receipt = await tx.wait(1, 30000);
  const registered = receipt?.logs.some(log =>
    log.address.toLowerCase() === network.contract && log.fragment?.name === name + 'Registered' &&
    log.args[0].toLowerCase() === address.toLowerCase());
  if (!registered || receipt.status !== 1 || receipt.from.toLowerCase() !== address.toLowerCase() ||
      receipt.to.toLowerCase() !== network.contract || tx.chainId !== BigInt(network.chainId) ||
      Number(await contract.getRole(address)) !== number) throw new Error('Wallet role was not confirmed.');
}

export async function signOperation(op, method, target) {
  if (!['addRecord', 'grantAccess', 'revokeAccess'].includes(method) || op.method !== method ||
      (target && target.toLowerCase() !== op.target)) throw new Error('The requested transaction changed.');
  const contract = await signerContract(op, op.patient);
  const tx = await contract[method](op.target, { chainId: op.chainId });
  return tx.hash;
}
