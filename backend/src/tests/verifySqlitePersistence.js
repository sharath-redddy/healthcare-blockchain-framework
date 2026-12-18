// Verification of SQLite Persistence Across Backend Process Restarts

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'health-restart-'));
const testDbPath = path.join(dir, 'fixture.sqlite');
const env = {
  ...process.env, DB_PATH: testDbPath, NODE_ENV: 'development', ISOLATED_TEST: '1',
  MASTER_ENCRYPTION_KEY: require('node:crypto').randomBytes(32).toString('hex'),
  LEGACY_MASTER_ENCRYPTION_KEY: '',
};
const run = code => execFileSync(process.execPath, ['-e', code], { cwd: __dirname, env, encoding: 'utf8' });

try {
  const out1 = run(`
    const { createUser, updateWalletAddress } = require('../services/userService');
    const { createRecord } = require('../services/recordService');
    const { setPublicKey } = require('../services/crypto/publicKeyRegistry');
    const { storePrivateKey } = require('../services/crypto/devKeyVault');

    const patient = createUser({ name: 'Vijay Kumar', role: 'PATIENT' });
    updateWalletAddress(patient.id, '0x70997970C51812dc3A010C7d01b50e0d17dc79C8');

    const doctor = createUser({ name: 'Dr. Sarah Smith', role: 'DOCTOR' });
    updateWalletAddress(doctor.id, '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC');

    setPublicKey(doctor.id, 'TEST_PUBLIC_KEY_PEM');
    storePrivateKey(doctor.id, 'TEST_PRIVATE_KEY_PEM');

    const { wrappedFileKey, encryptedPayload } = require('../services/crypto/aesService')
      .encryptMedicalFile(Buffer.from('synthetic restart'));
    require('node:fs').writeFileSync(process.env.DB_PATH + '.bin', encryptedPayload);
    const record = createRecord({
      patientId: patient.id,
      originalFilename: 'mri_scan_brain.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1048576,
      cid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
      ipfsMode: 'kubo',
      wrappedFileKey,
      txHash: '0xmock-tx-1234567890abcdef',
      onChainRecordId: '42'
    });

    console.log(JSON.stringify({
      patientId: patient.id,
      doctorId: doctor.id,
      recordId: record.id
    }));
  `);
  const ids = JSON.parse(out1.trim());
  console.log('Process 1 successfully registered:', ids);

  if (process.env.TEST_DATABASE_URL) {
    const check = run(`
      const db = require('../database/db').getDb();
      require('node:assert/strict').equal(db.dialect, 'postgres');
      console.log(db.prepare('SELECT count(*) n FROM records').get().n);
    `);
    assert.strictEqual(Number(check), 1);
  } else {
    assert(fs.existsSync(testDbPath), `Database file not found at ${testDbPath}`);
    const stat = fs.statSync(testDbPath);
    console.log(`Database file size on disk: ${stat.size} bytes`);
  }

  // Phase 2: Completely independent Process 2 simulates backend restart
  const out2 = run(`
    require('../services/crypto/keyManager').verifyStoredKeys();
    const { getUserById, listUsers } = require('../services/userService');
    const { getRecordById, listRecordsByPatient } = require('../services/recordService');
    const { getPublicKey } = require('../services/crypto/publicKeyRegistry');
    const { getPrivateKey } = require('../services/crypto/devKeyVault');

    const patient = getUserById('${ids.patientId}');
    const doctor = getUserById('${ids.doctorId}');
    const record = getRecordById('${ids.recordId}');
    const payload = require('node:fs').readFileSync(process.env.DB_PATH + '.bin');
    const plain = require('../services/crypto/aesService').decryptMedicalFile(payload, record.wrappedFileKey);
    require('node:assert/strict').equal(plain.toString(), 'synthetic restart');
    const patientRecords = listRecordsByPatient('${ids.patientId}');
    const docPubKey = getPublicKey('${ids.doctorId}');
    const docPrivKey = getPrivateKey('${ids.doctorId}');

    console.log(JSON.stringify({
      patientFound: Boolean(patient),
      patientName: patient ? patient.name : null,
      patientWallet: patient ? patient.walletAddress : null,
      doctorFound: Boolean(doctor),
      doctorName: doctor ? doctor.name : null,
      doctorWallet: doctor ? doctor.walletAddress : null,
      recordFound: Boolean(record),
      recordFilename: record ? record.originalFilename : null,
      recordCid: record ? record.cid : null,
      patientRecordsCount: patientRecords.length,
      docPubKeyMatches: docPubKey === 'TEST_PUBLIC_KEY_PEM',
      docPrivKeyMatches: docPrivKey === 'TEST_PRIVATE_KEY_PEM'
    }));
  `);
  const res = JSON.parse(out2.trim());
  console.log('Process 2 retrieved from disk after restart:');
  console.log(res);

  assert.strictEqual(res.patientFound, true);
  assert.strictEqual(res.patientName, 'Vijay Kumar');
  assert.strictEqual(res.patientWallet, '0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
  assert.strictEqual(res.doctorFound, true);
  assert.strictEqual(res.doctorName, 'Dr. Sarah Smith');
  assert.strictEqual(res.recordFound, true);
  assert.strictEqual(res.recordFilename, 'mri_scan_brain.pdf');
  assert.strictEqual(res.recordCid, 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi');
  assert.strictEqual(res.patientRecordsCount, 1);
  assert.strictEqual(res.docPubKeyMatches, true);
  assert.strictEqual(res.docPrivKeyMatches, true);

  console.log('\n✅ PERSISTENCE VERIFICATION PASSED: All user accounts, linked wallets, record metadata, and keys survived server restart!');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
