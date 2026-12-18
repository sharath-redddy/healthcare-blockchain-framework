const assert = require('node:assert/strict');
const { ethers } = require('hardhat');

describe('Test wallet funding', function () {
  it('rejects an unfunded signer without assigning the patient role', async function () {
    const contract = await ethers.deployContract('HealthcareRecords');
    await contract.waitForDeployment();
    const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
    assert.equal(await ethers.provider.getBalance(wallet.address), 0n);
    await assert.rejects(
      contract.connect(wallet).registerPatient({ gasLimit: 200000n }),
      /funds|balance|cost/i,
    );
    assert.equal(await contract.getRole(wallet.address), 0n);
  });
});
