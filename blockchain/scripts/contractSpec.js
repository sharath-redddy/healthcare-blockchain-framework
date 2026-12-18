// Run after hardhat compile. Keep both packages independently installable.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Interface, keccak256 } = require('ethers');
const artifact = require('../artifacts/contracts/HealthcareRecords.sol/HealthcareRecords.json');
const spec = {
  abi: new Interface(artifact.abi).format(),
  creationHash: keccak256(artifact.bytecode),
  runtimeHash: keccak256(artifact.deployedBytecode),
};
for (const project of ['frontend', 'backend']) {
  const file = path.resolve(__dirname, '../../', project, 'src/constants/contract.json');
  if (process.argv.includes('--write')) fs.writeFileSync(file, JSON.stringify(spec, null, 2) + '\n');
  assert.deepEqual(require(file), spec, project + ' ABI or runtime hash differs from Hardhat');
}
console.log('Both ABIs and runtime hashes match the compiled contract.');
