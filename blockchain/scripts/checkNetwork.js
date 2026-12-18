// This command cannot sign, deploy or publish data.
const { JsonRpcProvider, FetchRequest } = require('ethers');
const request = new FetchRequest('https://sepolia-rollup.arbitrum.io/rpc');
request.timeout = 12000;
const rpc = new JsonRpcProvider(request, 421614, { staticNetwork: true, batchMaxCount: 1 });
async function check() {
  const chain = Number(await rpc.send('eth_chainId', []));
  if (chain !== 421614) throw new Error();
  const finalized = await rpc.getBlock('finalized');
  const latest = await rpc.getBlock('latest');
  if (!finalized?.hash || !latest?.hash || finalized.number > latest.number) throw new Error();
  console.log('Read-only Arbitrum Sepolia probe', { chain, finalized: finalized.number, latest: latest.number });
}
check().catch(() => {
  console.error('RPC, network or finality check failed.');
  process.exitCode = 1;
}).finally(() => rpc.destroy());
