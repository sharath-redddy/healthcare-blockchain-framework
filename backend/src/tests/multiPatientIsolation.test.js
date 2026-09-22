// Multi-Patient Authorization Isolation & Security Matrix Tests
// Verifies:
// 1. Complete Patient A/B/C × Doctor 1/2 authorization isolation matrix
// 2. accessible-records endpoint strictly returns only records authorized for that doctor
// 3. Wallet-collision rejection preventing cross-user wallet sharing

const assert = require('assert');
const { getDb, resetDatabase } = require('../database/db');
const userService = require('../services/userService');
const recordService = require('../services/recordService');
const blockchainService = require('../services/blockchain/blockchainService');
const recordRoutes = require('../routes/recordRoutes');
const providerRoutes = require('../routes/providerRoutes');
const userRoutes = require('../routes/userRoutes');
const adminRoutes = require('../routes/adminRoutes');
const accessRoutes = require('../routes/accessRoutes');
const { ROLES } = require('../constants/roles');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS - ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL - ${name}`);
    console.log(`         ${err.message}`);
    failed++;
  }
}

async function run() {
  console.log('Running Multi-Patient Authorization Isolation & Security Tests...\n');

  resetDatabase();
  blockchainService.enableMockMode();

  const WALLET_PATIENT_A = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const WALLET_PATIENT_B = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  const WALLET_PATIENT_C = '0xCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
  const WALLET_DOCTOR_1  = '0x1111111111111111111111111111111111111111';
  const WALLET_DOCTOR_2  = '0x2222222222222222222222222222222222222222';
  const WALLET_ADMIN     = '0x9999999999999999999999999999999999999999';

  // Setup Users
  const patientA = userService.createUser({ name: 'Patient A', role: ROLES.PATIENT, walletAddress: WALLET_PATIENT_A });
  const patientB = userService.createUser({ name: 'Patient B', role: ROLES.PATIENT, walletAddress: WALLET_PATIENT_B });
  const patientC = userService.createUser({ name: 'Patient C', role: ROLES.PATIENT, walletAddress: WALLET_PATIENT_C });

  const doctor1 = userService.createUser({ name: 'Doctor 1', role: ROLES.DOCTOR, walletAddress: WALLET_DOCTOR_1 });
  const doctor2 = userService.createUser({ name: 'Doctor 2', role: ROLES.DOCTOR, walletAddress: WALLET_DOCTOR_2 });
  const admin = userService.createUser({ name: 'Hospital Admin', role: ROLES.HOSPITAL_ADMIN, walletAddress: WALLET_ADMIN });

  // Upload Medical Records
  const contentA = Buffer.from('CONFIDENTIAL MEDICAL RECORD FOR PATIENT A');
  const uploadA = await recordRoutes.uploadRecord({
    patientId: patientA.id,
    filename: 'record_patient_a.pdf',
    mimeType: 'application/pdf',
    fileBuffer: contentA,
  });
  assert.strictEqual(uploadA.statusCode, 201);
  const recordAId = uploadA.body.record.id;

  const contentB = Buffer.from('CONFIDENTIAL MEDICAL RECORD FOR PATIENT B');
  const uploadB = await recordRoutes.uploadRecord({
    patientId: patientB.id,
    filename: 'record_patient_b.pdf',
    mimeType: 'application/pdf',
    fileBuffer: contentB,
  });
  assert.strictEqual(uploadB.statusCode, 201);
  const recordBId = uploadB.body.record.id;

  const contentC = Buffer.from('CONFIDENTIAL MEDICAL RECORD FOR PATIENT C');
  const uploadC = await recordRoutes.uploadRecord({
    patientId: patientC.id,
    filename: 'record_patient_c.pdf',
    mimeType: 'application/pdf',
    fileBuffer: contentC,
  });
  assert.strictEqual(uploadC.statusCode, 201);
  const recordCId = uploadC.body.record.id;

  // Establish Grants:
  // Patient A -> Doctor 1 GRANTED, Doctor 2 DENIED
  // Patient B -> Doctor 1 DENIED,  Doctor 2 GRANTED
  // Patient C -> Doctor 1 DENIED,  Doctor 2 DENIED
  const grantAtoD1 = await accessRoutes.grantAccess({ patientId: patientA.id, providerId: doctor1.id });
  assert.strictEqual(grantAtoD1.statusCode, 200);

  const grantBtoD2 = await accessRoutes.grantAccess({ patientId: patientB.id, providerId: doctor2.id });
  assert.strictEqual(grantBtoD2.statusCode, 200);

  console.log('--- Executing 3-Patient × 2-Doctor Decryption Matrix ---');

  // Matrix Check 1: Doctor 1 on Patient A (ALLOW)
  await test('Doctor 1 can retrieve & decrypt Patient A record (200 ALLOW)', async () => {
    const res = await recordRoutes.retrieveDecryptedRecord({ recordId: recordAId, requesterId: doctor1.id });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.buffer.toString(), contentA.toString());
  });

  // Matrix Check 2: Doctor 1 on Patient B (DENY)
  await test('Doctor 1 CANNOT access Patient B record (403 DENY - No Cross-Patient Leak)', async () => {
    const res = await recordRoutes.retrieveDecryptedRecord({ recordId: recordBId, requesterId: doctor1.id });
    assert.strictEqual(res.statusCode, 403);
  });

  // Matrix Check 3: Doctor 1 on Patient C (DENY)
  await test('Doctor 1 CANNOT access Patient C record (403 DENY)', async () => {
    const res = await recordRoutes.retrieveDecryptedRecord({ recordId: recordCId, requesterId: doctor1.id });
    assert.strictEqual(res.statusCode, 403);
  });

  // Matrix Check 4: Doctor 2 on Patient A (DENY)
  await test('Doctor 2 CANNOT access Patient A record (403 DENY)', async () => {
    const res = await recordRoutes.retrieveDecryptedRecord({ recordId: recordAId, requesterId: doctor2.id });
    assert.strictEqual(res.statusCode, 403);
  });

  // Matrix Check 5: Doctor 2 on Patient B (ALLOW)
  await test('Doctor 2 can retrieve & decrypt Patient B record (200 ALLOW)', async () => {
    const res = await recordRoutes.retrieveDecryptedRecord({ recordId: recordBId, requesterId: doctor2.id });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.buffer.toString(), contentB.toString());
  });

  // Matrix Check 6: Doctor 2 on Patient C (DENY)
  await test('Doctor 2 CANNOT access Patient C record (403 DENY)', async () => {
    const res = await recordRoutes.retrieveDecryptedRecord({ recordId: recordCId, requesterId: doctor2.id });
    assert.strictEqual(res.statusCode, 403);
  });

  console.log('\n--- Executing Accessible-Records Discovery Isolation Tests ---');

  // Accessible-records Check 1: Doctor 1 receives strictly Patient A records
  await test('accessible-records for Doctor 1 returns ONLY Patient A records', async () => {
    const res = await providerRoutes.getAccessibleRecords({ providerId: doctor1.id });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.records.length, 1);
    assert.strictEqual(res.body.records[0].id, recordAId);
    assert.strictEqual(res.body.records[0].patientName, 'Patient A');
    assert.strictEqual(res.body.records.some((r) => r.id === recordBId || r.id === recordCId), false);
  });

  // Accessible-records Check 2: Doctor 2 receives strictly Patient B records
  await test('accessible-records for Doctor 2 returns ONLY Patient B records', async () => {
    const res = await providerRoutes.getAccessibleRecords({ providerId: doctor2.id });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.records.length, 1);
    assert.strictEqual(res.body.records[0].id, recordBId);
    assert.strictEqual(res.body.records[0].patientName, 'Patient B');
    assert.strictEqual(res.body.records.some((r) => r.id === recordAId || r.id === recordCId), false);
  });

  console.log('\n--- Executing Wallet Collision & Uniqueness Protection Tests ---');

  // Collision Check 1: Attempting to register a new user with an existing wallet returns 409
  await test('registerUser / createUser with an existing wallet returns 409 Conflict', async () => {
    const res = userRoutes.createUser({
      name: 'Duplicate Wallet Attacker',
      role: ROLES.PATIENT,
      walletAddress: WALLET_PATIENT_A,
    });
    assert.strictEqual(res.statusCode, 409);
    assert.ok(res.body.error.includes('already linked'));
  });

  // Collision Check 2: Attempting to link an already linked wallet onto another user returns 409
  await test('linkWallet with an already assigned wallet returns 409 Conflict', async () => {
    const unlinkedUser = userService.createUser({ name: 'Unlinked Patient', role: ROLES.PATIENT });
    const res = userRoutes.linkWallet(unlinkedUser.id, WALLET_DOCTOR_1);
    assert.strictEqual(res.statusCode, 409);
    assert.ok(res.body.error.includes('already linked'));
  });

  // Collision Check 3: Admin createUser with colliding wallet returns 409 Conflict
  await test('adminRoutes.createUser with colliding wallet returns 409 Conflict', async () => {
    const res = adminRoutes.createUser({
      adminId: admin.id,
      name: 'Dr. Copycat',
      role: ROLES.DOCTOR,
      walletAddress: WALLET_DOCTOR_2,
    });
    assert.strictEqual(res.statusCode, 409);
    assert.ok(res.body.error.includes('already linked'));
  });

  // Collision Check 4: Multiple users can exist without wallets (NULL/empty) without error
  await test('multiple users with NULL wallets do not collide', async () => {
    const u1 = userService.createUser({ name: 'Walletless 1', role: ROLES.PATIENT });
    const u2 = userService.createUser({ name: 'Walletless 2', role: ROLES.PATIENT });
    assert.ok(u1.id && u2.id);
    assert.strictEqual(u1.walletAddress, null);
    assert.strictEqual(u2.walletAddress, null);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
}

run();
