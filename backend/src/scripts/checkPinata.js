// Manual opt-in only. The probe accepts no input file and uses a throwaway
// key so it cannot open production records or alter the application database.
const { randomBytes, randomUUID } = require('node:crypto');
const { strict: assert } = require('node:assert');
const storage = require('../services/ipfs/ipfsService');
const aes = require('../services/crypto/aesService');

async function run() {
  if (process.env.IPFS_PROVIDER !== 'pinata' || storage.checkConfig() !== 'pinata') {
    throw new storage.StorageError(503, 'Pinata configuration required.');
  }
  process.env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  delete process.env.LEGACY_MASTER_ENCRYPTION_KEY;
  const plain = Buffer.from('synthetic pinata storage check ' + randomUUID());
  const { encryptedPayload, wrappedFileKey } = aes.encryptMedicalFile(plain);
  const id = randomUUID();
  console.log('Private dashboard lookup name for this disposable test:', id + '.json');
  const { cid } = await storage.uploadEncryptedFile(encryptedPayload, undefined, { id, stored() {} });
  const recovered = await storage.retrieveEncryptedFile(cid, 'pinata');
  assert.ok(!recovered.includes(plain));
  assert.ok(aes.decryptMedicalFile(recovered, wrappedFileKey).equals(plain));
  console.log('Pinata probe passed. One encrypted test pin remains for manual review.');
}

run().catch(err => {
  console.error(err instanceof storage.StorageError ? err.message : 'Pinata probe failed.');
  process.exitCode = 1;
});
