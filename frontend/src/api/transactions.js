import { walletError } from '../services/testNetworks';
import { API_BASE_URL } from './origin';
import { signOperation } from '../services/web3Service';

async function chainRequest(path, body) {
  const res = await fetch(API_BASE_URL + '/api/chain' + path, {
    credentials: 'include',
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to verify transaction.');
  return data;
}

export const networkInfo = () => chainRequest('');
export const openOperations = () => chainRequest('/operations');
export const checkOperation = (id, params = {}) => chainRequest('/operations/' + id, params);

export async function finishOperation(body, method, target) {
  const op = body.operation;
  if (!op) {
    if (body.mode === 'mock' || (method === 'addRecord' && body.mode === 'offline')) return body;
    throw new Error('Missing transaction instructions.');
  }
  let txHash;
  try {
    txHash = await signOperation(op, method, target);
  } catch (err) {
    if (err.code === 'ACTION_REJECTED' || err.code === 4001) {
      await checkOperation(op.id, { cancel: true });
      throw new Error('Wallet request rejected. No confirmation was received.');
    }
    throw new Error(walletError(err, op.chainId) + ' Check pending operations before retrying.');
  }
  // Persist the hash immediately. Confirmation is determined by the API,
  // even if the wallet loses its connection while mining.
  const publicChain = op.chainId === 421614;
  for (let attempt = 0; attempt < (publicChain ? 2 : 8); attempt++) {
    const result = await checkOperation(op.id, { txHash });
    if (result.status === 'confirmed') return result;
    if (publicChain && result.operation?.txHash) break;
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
  throw Object.assign(new Error(publicChain
    ? 'Transaction pending. Arbitrum Sepolia finality can take several minutes. Use Check transaction later.'
    : 'Transaction pending. Check its status before submitting another request.'), { pending: true });
}
