export const testNetworks = {
  31337: {
    chainId: '0x7a69', chainName: 'Hardhat Localhost',
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['http://127.0.0.1:8545'],
  },
  421614: {
    chainId: '0x66eee', chainName: 'Arbitrum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://sepolia-rollup.arbitrum.io/rpc'],
    blockExplorerUrls: ['https://sepolia.arbiscan.io'],
  },
};

export function realMode(mode) {
  return mode === 'hardhat' || mode === 'arbitrumSepolia';
}

export async function selectNetwork(wallet, expected) {
  const network = testNetworks[expected];
  if (!wallet || !network) throw new Error('Select Hardhat or Arbitrum Sepolia in the application settings.');
  const current = async () => Number(await wallet.request({ method: 'eth_chainId' }));
  const switchChain = () => wallet.request({
    method: 'wallet_switchEthereumChain', params: [{ chainId: network.chainId }],
  });
  if (await current() === expected) return;
  try {
    await switchChain();
  } catch (err) {
    if ((err.code ?? err.data?.originalError?.code) !== 4902) throw err;
    await wallet.request({ method: 'wallet_addEthereumChain', params: [network] });
    if (await current() !== expected) await switchChain();
  }
  if (await current() !== expected) throw new Error('Switch MetaMask to ' + network.chainName + ' and retry.');
}

export function walletError(err, chainId) {
  const code = err.code;
  if (code === 4001 || code === 'ACTION_REJECTED') return 'Wallet request rejected.';
  if (code === 'INSUFFICIENT_FUNDS' || /insufficient funds/i.test(err.info?.error?.message || err.message || '')) {
    return chainId === 421614 ? 'Insufficient test ETH. Use a free Arbitrum Sepolia faucet.' :
      'Insufficient local test ETH. Select a funded Hardhat account.';
  }
  if (code === 'CALL_EXCEPTION') return 'Contract call failed. Check the registered roles and current permission.';
  if (code === 'TIMEOUT') return 'Wallet timed out. Check the transaction before retrying.';
  if (code === 'NETWORK_ERROR' || code === 'SERVER_ERROR') return 'Network unavailable. Check the RPC and wallet network.';
  return err.shortMessage || err.message || 'Wallet unavailable.';
}

export function explorerLink(hash, url) {
  if (!/^0x[a-f0-9]{64}$/i.test(hash)) return null;
  const expected = testNetworks[421614].blockExplorerUrls[0] + '/tx/' + hash;
  return url === expected ? expected : null;
}
