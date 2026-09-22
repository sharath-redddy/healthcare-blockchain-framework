// Verification of SQLite Persistence Across Backend Process Restarts

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const testDbPath = path.resolve(__dirname, '../../database/healthcare.sqlite');
console.log(`[Persistence Verification] Target SQLite DB: ${testDbPath}`);

const proc1File = path.resolve(__dirname, '_proc1_temp.js');
const proc2File = path.resolve(__dirname, '_proc2_temp.js');

try {
  // Phase 1: Script 1 creates users and records
  fs.writeFileSync(
    proc1File,
    `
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

    const record = createRecord({
      patientId: patient.id,
      originalFilename: 'mri_scan_brain.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1048576,
      cid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
      ipfsMode: 'kubo',
      wrappedFileKey: 'dGVzdC13cmFwcGVkLWtleS1kYXRh',
      txHash: '0xmock-tx-1234567890abcdef',
      onChainRecordId: '42'
    });

    console.log(JSON.stringify({
      patientId: patient.id,
      doctorId: doctor.id,
      recordId: record.id
    }));
    `
  );

  console.log('\n--- Phase 1: Running Process 1 (Writing to SQLite) ---');
  const out1 = execFileSync(process.execPath, [proc1File], {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, DB_PATH: './database/healthcare.sqlite', NODE_ENV: 'development' },
    encoding: 'utf8',
  });

  const ids = JSON.parse(out1.trim());
  console.log('Process 1 successfully registered:', ids);

  assert(fs.existsSync(testDbPath), `Database file not found at ${testDbPath}`);
  const stat = fs.statSync(testDbPath);
  console.log(`Database file size on disk: ${stat.size} bytes`);

  // Phase 2: Completely independent Process 2 simulates backend restart
  fs.writeFileSync(
    proc2File,
    `
    const { getUserById, listUsers } = require('../services/userService');
    const { getRecordById, listRecordsByPatient } = require('../services/recordService');
    const { getPublicKey } = require('../services/crypto/publicKeyRegistry');
    const { getPrivateKey } = require('../services/crypto/devKeyVault');

    const patient = getUserById('${ids.patientId}');
    const doctor = getUserById('${ids.doctorId}');
    const record = getRecordById('${ids.recordId}');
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
    `
  );

  console.log('\n--- Phase 2: Running Process 2 (Simulating Backend Restart & Reading from SQLite) ---');
  const out2 = execFileSync(process.execPath, [proc2File], {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, DB_PATH: './database/healthcare.sqlite', NODE_ENV: 'development' },
    encoding: 'utf8',
  });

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
  if (fs.existsSync(proc1File)) fs.unlinkSync(proc1File);
  if (fs.existsSync(proc2File)) fs.unlinkSync(proc2File);
}
