const { ethers } = require('hardhat');
const { checkChain, verifyDeployment } = require('./verifyDeployment');

async function main() {
  const id = await checkChain();
  let signer;
  if (id === 421614) {
    if (process.env.CONFIRM_TESTNET_DEPLOY !== '421614' || !process.env.ARBITRUM_SEPOLIA_DEPLOYER_KEY ||
        process.env.DEPLOYMENT_TX_HASH || process.env.CONTRACT_ADDRESS) {
      console.error('Requires explicit testnet approval, a dedicated signer and no existing deployment settings.');
      process.exitCode = 1;
      return;
    }
    signer = new ethers.Wallet(process.env.ARBITRUM_SEPOLIA_DEPLOYER_KEY, ethers.provider);
    if (await ethers.provider.getBalance(signer.address) === 0n) {
      console.error('No Arbitrum Sepolia test ETH. Use a free faucet.');
      process.exitCode = 1;
      return;
    }
  } else [signer] = await ethers.getSigners();
  const factory = await ethers.getContractFactory('HealthcareRecords', signer);
  const contract = await factory.deploy();
  const tx = contract.deploymentTransaction();
  console.log('CONTRACT_ADDRESS=' + contract.target);
  console.log('DEPLOYMENT_TX_HASH=' + tx.hash);
  await tx.wait(1, 120000);
  await verifyDeployment(contract.target, tx.hash);
}
main().catch(err => {
  console.error(err.code === 'INSUFFICIENT_FUNDS' ? 'Insufficient test ETH. Use a free faucet.' :
    'Deployment unconfirmed. Check the transaction and wallet nonce before retrying.');
  process.exitCode = 1;
});
