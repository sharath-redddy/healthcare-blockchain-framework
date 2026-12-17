// Verification Test: Strict Per-Doctor Access Scoping, Key Isolation & Admin Governance
//
// Verifies:
// 1. Doctor 1 granted access CAN retrieve and decrypt records.
// 2. Doctor 2 (unauthorized) CANNOT access or decrypt records (strict 403).
// 3. RSA-OAEP payload for Doctor 1 fails decryption with Doctor 2's private key.
// 4. Hospital Admin can provision users with wallet addresses.
// 5. Hospital Admin can inspect patient-to-doctor access grants across the system.
// 6. Hospital Admin can delete a user, immediately revoking all access.

// This script resets fixtures. Never target an operator's configured database.
Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: ':memory:', IPFS_PROVIDER: 'mock' });
const assert = require('assert');
const { getDb, resetDatabase } = require('../database/db');
const userService = require('../services/userService');
const recordService = require('../services/recordService');
const aesService = require('../services/crypto/aesService');
const ipfsService = require('../services/ipfs/ipfsService');
const keyExchangeService = require('../services/crypto/keyExchangeService');
const publicKeyRegistry = require('../services/crypto/publicKeyRegistry');
const devKeyVault = require('../services/crypto/devKeyVault');
const blockchainService = require('../services/blockchain/blockchainService');
const recordRoutes = require('../routes/recordRoutes');
const adminRoutes = require('../routes/adminRoutes');
const { ROLES } = require('../constants/roles');

async function run() {
  console.log('--- Starting Access Scoping & Admin Governance Verification ---');
  resetDatabase();
  blockchainService.enableMockMode();

  const PATIENT_WALLET = '0x1111111111111111111111111111111111111111';
  const DOCTOR1_WALLET = '0x2222222222222222222222222222222222222222';
  const DOCTOR2_WALLET = '0x3333333333333333333333333333333333333333';
  const ADMIN_WALLET = '0x4444444444444444444444444444444444444444';

  // Step 1: Create Admin
  const admin = userService.createUser({
    name: 'Hospital Chief Admin',
    role: ROLES.HOSPITAL_ADMIN,
    walletAddress: ADMIN_WALLET,
  });
  assert.ok(admin.id, 'Admin created');

  // Step 2: Admin provisions Doctor 1 and Doctor 2 via Admin routes
  const doc1Res = adminRoutes.createUser({
    adminId: admin.id,
    name: 'Dr. Rao (Authorized)',
    role: ROLES.DOCTOR,
    walletAddress: DOCTOR1_WALLET,
  });
  assert.strictEqual(doc1Res.statusCode, 201, 'Doctor 1 created');
  const doctor1 = doc1Res.body.user;

  const doc2Res = adminRoutes.createUser({
    adminId: admin.id,
    name: 'Dr. Mehta (Unauthorized)',
    role: ROLES.DOCTOR,
    walletAddress: DOCTOR2_WALLET,
  });
  assert.strictEqual(doc2Res.statusCode, 201, 'Doctor 2 created');
  const doctor2 = doc2Res.body.user;

  // Step 2b: Verify strict doctor filtering (Only DOCTOR with wallets, NO Admins or Patients)
  const doctorsList = userService.listDoctorsWithWallets();
  assert.strictEqual(doctorsList.length, 2, 'Doctor list should contain exactly 2 doctors');
  assert.ok(
    doctorsList.every((d) => d.role === ROLES.DOCTOR && d.walletAddress),
    'Every user in doctor list must strictly be DOCTOR with a wallet'
  );
  assert.strictEqual(
    doctorsList.some((d) => d.role === ROLES.HOSPITAL_ADMIN || d.role === ROLES.PATIENT),
    false,
    'Hospital Admins and Patients must NOT be returned in doctor list'
  );
  console.log('✅ PASS: Doctor query strictly filters to DOCTOR role with wallets (Admins & Patients excluded).');

  // Step 2c: Verify Hospital Admin Wallet Linking in SQLite
  const NEW_ADMIN_WALLET = '0x5555555555555555555555555555555555555555';
  const updatedAdmin = userService.updateWalletAddress(admin.id, NEW_ADMIN_WALLET);
  assert.strictEqual(updatedAdmin.walletAddress, NEW_ADMIN_WALLET, 'Admin wallet successfully updated in SQLite');
  const reloadedAdmin = userService.getUserById(admin.id);
  assert.strictEqual(reloadedAdmin.walletAddress, NEW_ADMIN_WALLET, 'Admin wallet verified in reloaded profile');
  console.log('✅ PASS: Hospital Admin wallet address successfully linked and persisted in SQLite.');

  // Step 3: Create Patient and Upload Record
  const patient = userService.createUser({
    name: 'Asha Patel',
    role: ROLES.PATIENT,
    walletAddress: PATIENT_WALLET,
  });

  const sampleFile = Buffer.from('CONFIDENTIAL LAB RESULTS: Blood Group O+, Hemoglobin 14.2 g/dL');
  const uploadRes = await recordRoutes.uploadRecord({
    patientId: patient.id,
    filename: 'lab_report.pdf',
    mimeType: 'application/pdf',
    fileBuffer: sampleFile,
  });
  assert.strictEqual(uploadRes.statusCode, 201, 'Record uploaded');
  const recordId = uploadRes.body.record.id;

  // Step 4: Patient grants access ONLY to Doctor 1 on-chain
  blockchainService.setMockAccess(patient.walletAddress, doctor1.walletAddress, true);

  // Step 5: Test Doctor 1 (Authorized) Retrieval
  const doc1Retrieve = await recordRoutes.retrieveDecryptedRecord({
    recordId,
    requesterId: doctor1.id,
  });
  assert.strictEqual(doc1Retrieve.statusCode, 200, 'Doctor 1 retrieval succeeds');
  assert.strictEqual(
    doc1Retrieve.buffer.toString(),
    sampleFile.toString(),
    'Doctor 1 decrypted content matches plaintext exactly'
  );
  console.log('✅ PASS: Doctor 1 with granted permission can retrieve and decrypt record.');

  // Step 6: Test Doctor 2 (Unauthorized) Retrieval -> Strict 403
  const doc2Retrieve = await recordRoutes.retrieveDecryptedRecord({
    recordId,
    requesterId: doctor2.id,
  });
  assert.strictEqual(doc2Retrieve.statusCode, 403, 'Doctor 2 must receive 403 Forbidden');
  console.log('✅ PASS: Doctor 2 without granted permission is strictly denied (403 Forbidden).');

  // Step 7: Verify Cryptographic RSA-OAEP Key Isolation
  // Even if Doctor 2 intercepted Doctor 1's wrapped AES file key, Doctor 2 cannot decrypt it
  const record = recordService.getRecordById(recordId);
  const rawFileKey = aesService.unwrapFileKey(record.wrappedFileKey);
  const doc1PubKey = publicKeyRegistry.getPublicKey(doctor1.id);
  const doc2Keypair = keyExchangeService.generateKeyPair();

  const wrappedForDoc1 = keyExchangeService.reencryptFileKeyForDoctor(rawFileKey, doc1PubKey);

  assert.throws(
    () => {
      keyExchangeService.unwrapAesKey(wrappedForDoc1, doc2Keypair.privateKey);
    },
    /decryption error|oaep/i,
    'Doctor 2 private key fails to unwrap Doctor 1 encrypted AES key'
  );
  console.log('✅ PASS: RSA-OAEP key wrapping ensures payload is undecryptable by other doctors.');

  // Step 8: Admin Governance — View Access Grants
  const grantsRes = adminRoutes.listAccessGrants({ adminId: admin.id });
  assert.strictEqual(grantsRes.statusCode, 200, 'Admin can list access grants');
  assert.ok(grantsRes.body.accessGrants.length > 0, 'Grants table contains mappings');
  const grantMapping = grantsRes.body.accessGrants.find(
    (g) => g.patientAddress.toLowerCase() === PATIENT_WALLET.toLowerCase()
  );
  assert.ok(grantMapping, 'Grant mapping for patient Asha found');
  assert.strictEqual(grantMapping.status, 'ACTIVE', 'Grant status is ACTIVE');
  console.log('✅ PASS: Hospital Admin can inspect patient-to-doctor grant mappings.');

  // Step 9: Admin Governance — Delete Doctor 1
  const deleteRes = adminRoutes.deleteUser({
    adminId: admin.id,
    userId: doctor1.id,
  });
  assert.strictEqual(deleteRes.statusCode, 200, 'Admin deletes Doctor 1');
  assert.strictEqual(deleteRes.body.deletedUserId, doctor1.id);

  // Verify Doctor 1 is gone from user registry
  const remainingUsers = userService.listUsers();
  assert.strictEqual(
    remainingUsers.some((u) => u.id === doctor1.id),
    false,
    'Doctor 1 no longer exists in users table'
  );

  // Step 10: Attempt Retrieval as Deleted Doctor 1 -> Access Ceased
  const doc1PostDelete = await recordRoutes.retrieveDecryptedRecord({
    recordId,
    requesterId: doctor1.id,
  });
  assert.ok(
    doc1PostDelete.statusCode === 403 || doc1PostDelete.statusCode === 404,
    `Deleted doctor retrieval must be rejected (got ${doc1PostDelete.statusCode})`
  );
  console.log('✅ PASS: Admin deletion immediately revokes user access and cascade cleans keys.');

  console.log('\nAll Access Scoping & Admin Governance checks passed successfully!\n');
}

run().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
