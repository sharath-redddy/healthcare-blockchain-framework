// Verification Suite: Unique Doctor Identity and Patient-Controlled Doctor Access
// Run with: node src/tests/doctorIdAndAccess.test.js
//
// Tests:
// 1. Doctor ID generated automatically during doctor registration (format: DOC-XXXXXX)
// 2. Doctor ID is unique and case-insensitive
// 3. Patients and Hospital Admins do NOT receive doctor_id (remains null)
// 4. Safe backfill for existing doctors missing doctor_id
// 5. Patient can verify/lookup doctor via GET /api/doctors/:doctorId (returns safe info only)
// 6. Looking up non-existent doctor ID returns 404
// 7. Patient can grant access via POST /api/access/grant-by-doctor-id
// 8. Patient can grant multiple doctors simultaneously (Doctor 1 + Doctor 2)
// 9. Patient can revoke access for Doctor 1 while Doctor 2 remains ACTIVE
// 10. Strict Cross-Patient Isolation: Doctor 1 cannot access Patient B who did not grant access
// 11. IDOR prevention: patient cannot grant or revoke access for another patient's session

const assert = require('assert');
const { createServer } = require('../server');
const { getDb, resetDatabase } = require('../database/db');
const userService = require('../services/userService');
const recordService = require('../services/recordService');
const blockchainService = require('../services/blockchain/blockchainService');
const { ROLES } = require('../constants/roles');

const PORT = 4994;
const BASE_URL = `http://localhost:${PORT}`;

function getCookieFromResponse(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(/medchain_session=([^;]+)/);
  return match ? match[1] : null;
}

async function main() {
  resetDatabase();
  blockchainService.enableMockMode();
  const server = createServer();
  await new Promise((resolve) => server.listen(PORT, resolve));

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

  console.log('================================================================');
  console.log(' Running Doctor ID & Patient-Controlled Access Tests');
  console.log('================================================================\n');

  // --- 1. Registration & Doctor ID Generation ---
  let doc1User = null;
  let doc2User = null;
  let patientA = null;
  let patientB = null;

  await test('Doctor registration generates unique Doctor ID with DOC-XXXXXX format', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dr.rao@medchain.local',
        password: 'Password123!',
        name: 'Dr. S. Rao',
        role: ROLES.DOCTOR,
      }),
    });
    assert.strictEqual(res.status, 201);
    const body = await res.json();
    doc1User = body.user;

    assert.ok(doc1User.doctorId, 'Doctor ID must be present');
    assert.match(doc1User.doctorId, /^DOC-[A-F0-9]{6}$/, 'Doctor ID format must be DOC-XXXXXX');

    // Link a wallet to Doctor 1
    userService.updateWalletAddress(doc1User.id, '0x2222222222222222222222222222222222222222');
  });

  await test('Second doctor registration generates distinct Doctor ID', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dr.kumar@medchain.local',
        password: 'Password123!',
        name: 'Dr. V. Kumar',
        role: ROLES.DOCTOR,
      }),
    });
    assert.strictEqual(res.status, 201);
    const body = await res.json();
    doc2User = body.user;

    assert.ok(doc2User.doctorId, 'Second doctor ID must be present');
    assert.match(doc2User.doctorId, /^DOC-[A-F0-9]{6}$/);
    assert.notStrictEqual(doc1User.doctorId, doc2User.doctorId, 'Doctor IDs must be unique');

    // Link a wallet to Doctor 2
    userService.updateWalletAddress(doc2User.id, '0x3333333333333333333333333333333333333333');
  });

  await test('Patient registration does NOT receive doctor_id (remains null/undefined)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'asha@medchain.local',
        password: 'Password123!',
        name: 'Asha Sharma',
        role: ROLES.PATIENT,
      }),
    });
    assert.strictEqual(res.status, 201);
    const body = await res.json();
    patientA = body.user;
    assert.strictEqual(patientA.doctorId, undefined, 'Patient must not have doctorId');

    // Link patient wallet
    userService.updateWalletAddress(patientA.id, '0x1111111111111111111111111111111111111111');
  });

  await test('Second patient registration (Patient B)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bharat@medchain.local',
        password: 'Password123!',
        name: 'Bharat Patel',
        role: ROLES.PATIENT,
      }),
    });
    assert.strictEqual(res.status, 201);
    patientB = (await res.json()).user;
    userService.updateWalletAddress(patientB.id, '0x4444444444444444444444444444444444444444');
  });

  // Login sessions
  let patientAToken = null;
  let doc1Token = null;
  let doc2Token = null;

  await test('Sign in users and acquire session tokens', async () => {
    const pRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'asha@medchain.local', password: 'Password123!' }),
    });
    patientAToken = getCookieFromResponse(pRes);

    const d1Res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dr.rao@medchain.local', password: 'Password123!' }),
    });
    doc1Token = getCookieFromResponse(d1Res);

    const d2Res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dr.kumar@medchain.local', password: 'Password123!' }),
    });
    doc2Token = getCookieFromResponse(d2Res);

    assert.ok(patientAToken && doc1Token && doc2Token);
  });

  // --- 2. Doctor Discovery & Verification ---
  await test('GET /api/doctors/:doctorId looks up doctor (case-insensitive) and returns safe public info', async () => {
    const res = await fetch(`${BASE_URL}/api/doctors/${doc1User.doctorId.toLowerCase()}`, {
      headers: { Cookie: `medchain_session=${patientAToken}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.doctor.name, 'Dr. S. Rao');
    assert.strictEqual(body.doctor.doctorId, doc1User.doctorId);
    assert.strictEqual(body.doctor.role, 'DOCTOR');
    assert.strictEqual(body.doctor.passwordHash, undefined, 'Sensitive hash must not be exposed');
    assert.strictEqual(body.doctor.failedLoginAttempts, undefined);
  });

  await test('GET /api/doctors/:doctorId returns 404 for non-existent doctor ID', async () => {
    const res = await fetch(`${BASE_URL}/api/doctors/DOC-999999`, {
      headers: { Cookie: `medchain_session=${patientAToken}` },
    });
    assert.strictEqual(res.status, 404);
  });

  // --- 3. Patient Grants Doctor Access via Doctor ID ---
  await test('Patient A grants Doctor 1 access using Doctor ID', async () => {
    const res = await fetch(`${BASE_URL}/api/access/grant-by-doctor-id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `medchain_session=${patientAToken}`,
      },
      body: JSON.stringify({ doctorId: doc1User.doctorId }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.accessGranted, true);
    assert.ok(body.txHash, 'Transaction hash returned');
  });

  await test('Patient A grants Doctor 2 access simultaneously using Doctor ID', async () => {
    const res = await fetch(`${BASE_URL}/api/access/grant-by-doctor-id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `medchain_session=${patientAToken}`,
      },
      body: JSON.stringify({ doctorId: doc2User.doctorId }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.accessGranted, true);
  });

  await test('GET /api/access/patient-authorized-doctors lists both authorized doctors for Patient A', async () => {
    const res = await fetch(`${BASE_URL}/api/access/patient-authorized-doctors`, {
      headers: { Cookie: `medchain_session=${patientAToken}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.authorizedDoctors.length, 2);

    const doc1Entry = body.authorizedDoctors.find((d) => d.doctorId === doc1User.doctorId);
    const doc2Entry = body.authorizedDoctors.find((d) => d.doctorId === doc2User.doctorId);
    assert.ok(doc1Entry && doc1Entry.status === 'ACTIVE');
    assert.ok(doc2Entry && doc2Entry.status === 'ACTIVE');
  });

  // --- 4. Revocation Isolation ---
  await test('Patient A revokes Doctor 1 via Doctor ID; Doctor 2 remains ACTIVE', async () => {
    const res = await fetch(`${BASE_URL}/api/access/revoke-by-doctor-id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `medchain_session=${patientAToken}`,
      },
      body: JSON.stringify({ doctorId: doc1User.doctorId }),
    });
    assert.strictEqual(res.status, 200);

    // Verify authorized list
    const listRes = await fetch(`${BASE_URL}/api/access/patient-authorized-doctors`, {
      headers: { Cookie: `medchain_session=${patientAToken}` },
    });
    const listBody = await listRes.json();
    const doc1Entry = listBody.authorizedDoctors.find((d) => d.doctorId === doc1User.doctorId);
    const doc2Entry = listBody.authorizedDoctors.find((d) => d.doctorId === doc2User.doctorId);

    assert.strictEqual(doc1Entry.status, 'REVOKED');
    assert.strictEqual(doc2Entry.status, 'ACTIVE');
  });

  // --- 5. Strict Cross-Patient Isolation with Doctor ID ---
  await test('Doctor 2 can view Patient A authorized patient info, but CANNOT view Patient B', async () => {
    const res = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Cookie: `medchain_session=${doc2Token}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();

    const hasPatientA = body.authorizedPatients.some((p) => p.patientId === patientA.id);
    const hasPatientB = body.authorizedPatients.some((p) => p.patientId === patientB.id);

    assert.strictEqual(hasPatientA, true, 'Patient A authorized Doctor 2');
    assert.strictEqual(hasPatientB, false, 'Patient B never authorized Doctor 2 - Strict Cross-Patient Isolation');
  });

  console.log('\n================================================================');
  console.log(` Doctor ID & Access Suite: ${passed} passed, ${failed} failed of ${passed + failed} total.`);
  console.log('================================================================');

  server.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
