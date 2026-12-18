import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectNetwork, walletError, explorerLink, realMode } from '../src/services/testNetworks.js';

test('unknown Arbitrum network added, switched and checked again', async () => {
  let id = '0x1', added = false, switches = 0;
  const wallet = { async request({ method, params }) {
    if (method === 'eth_chainId') return id;
    if (method === 'wallet_switchEthereumChain') {
      switches++;
      assert.equal(params[0].chainId, '0x66eee');
      if (!added) throw Object.assign(new Error(), { code: 4902 });
      id = params[0].chainId;
      return;
    }
    assert.equal(method, 'wallet_addEthereumChain');
    assert.deepEqual(params[0].rpcUrls, ['https://sepolia-rollup.arbitrum.io/rpc']);
    assert.equal(params[0].nativeCurrency.symbol, 'ETH');
    assert.equal(params[0].chainId, '0x66eee');
    added = true;
  } };
  await selectNetwork(wallet, 421614);
  await selectNetwork(wallet, 421614);
  assert.equal(switches, 2);
  assert.equal(id, '0x66eee');
});

test('switch cancellation, ignored switch, mainnet configuration and missing wallet rejected', async () => {
  const wallet = { request: async ({ method }) => {
    if (method === 'eth_chainId') return '0x1';
    throw Object.assign(new Error(), { code: 4001 });
  } };
  await assert.rejects(selectNetwork(wallet, 421614), { code: 4001 });
  await assert.rejects(selectNetwork({ request: async () => '0x1' }, 421614), /Switch MetaMask/);
  await assert.rejects(selectNetwork(wallet, 1));
  await assert.rejects(selectNetwork(null, 31337));
  await selectNetwork({ request: async () => '0x7a69' }, 31337);
  assert.equal(realMode('mock'), false);
  assert.equal(realMode('unavailable'), false);
});

test('wallet failures distinguish test funds, cancellation, reverts, timeouts and outages', () => {
  assert.match(walletError({ code: 'INSUFFICIENT_FUNDS' }, 421614), /free Arbitrum Sepolia faucet/);
  assert.match(walletError({ code: 'ACTION_REJECTED' }), /rejected/);
  assert.match(walletError({ code: 'CALL_EXCEPTION' }), /failed/);
  assert.match(walletError({ code: 'TIMEOUT' }), /timed out/);
  assert.match(walletError({ code: 'NETWORK_ERROR' }), /Network unavailable/);
});

test('only matching Arbiscan Sepolia URL and full transaction hash render a link', () => {
  const hash = '0x' + 'a'.repeat(64);
  const url = 'https://sepolia.arbiscan.io/tx/' + hash;
  assert.equal(explorerLink(hash, url), url);
  for (const bad of [null, url + '?extra', 'https://example.invalid/tx/' + hash]) {
    assert.equal(explorerLink(hash, bad), null);
  }
  assert.equal(explorerLink('0xmock-123', url), null);
});
