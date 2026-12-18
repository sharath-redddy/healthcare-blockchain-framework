const hre = require('hardhat');
const { ethers, network } = hre;
require('./contractSpec');

async function checkChain() {
  const expected = { localhost: 31337, hardhat: 31337, arbitrumSepolia: 421614 }[network.name];
  const actual = Number(await network.provider.send('eth_chainId'));
  if (!expected || actual !== expected) throw new Error('Unsupported network.');
  return actual;
}

async function verifyDeployment(address, hash) {
  const chainId = await checkChain();
  const artifact = await hre.artifacts.readArtifact('HealthcareRecords');
  const rpc = ethers.provider;
  const [tx, receipt, code] = await Promise.all([
    rpc.getTransaction(hash), rpc.getTransactionReceipt(hash), rpc.getCode(address),
  ]);
  if (!tx || !receipt || receipt.status !== 1 || tx.to !== null || tx.value !== 0n ||
      tx.chainId !== BigInt(chainId) || tx.data !== artifact.bytecode ||
      tx.from !== receipt.from || tx.hash !== receipt.hash || receipt.blockHash !== tx.blockHash ||
      ethers.getCreateAddress(tx) !== ethers.getAddress(address) ||
      receipt.contractAddress !== ethers.getAddress(address) || code !== artifact.deployedBytecode) {
    throw new Error('Deployment verification failed.');
  }
  const block = await rpc.getBlock(receipt.blockNumber);
  if (block.hash !== receipt.blockHash || block.transactions[receipt.index] !== tx.hash) {
    throw new Error('Deployment is no longer canonical.');
  }
  const final = chainId === 31337 || (await rpc.getBlock('finalized')).number >= block.number;
  console.log('Chain', chainId, 'block', block.number, 'deployer', tx.from);
  console.log('Verified runtime hash', ethers.keccak256(code));
  if (chainId === 421614) {
    console.log('https://sepolia.arbiscan.io/tx/' + tx.hash);
    console.log('https://sepolia.arbiscan.io/address/' + address);
  }
  if (!final) {
    console.log('Mined, awaiting finality. Run verify:deployment again later. Do not redeploy.');
    process.exitCode = 2;
  } else console.log('Canonical deployment verified.');
}
module.exports = { checkChain, verifyDeployment };
if (require.main === module) {
  verifyDeployment(process.env.CONTRACT_ADDRESS, process.env.DEPLOYMENT_TX_HASH).catch(() => {
    console.error('Unable to verify chain, deployment receipt, contract or RPC. Check configuration.');
    process.exitCode = 1;
  });
}
