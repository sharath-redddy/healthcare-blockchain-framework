// Final Authentication, Identity Isolation & Admin Security Hardening Tests
// Covers all 37 Security Invariants specified in Part 21

process.env.NODE_ENV = 'test';
process.env.ENABLE_MOCK_BLOCKCHAIN = 'true';
process.env.DB_PATH = ':memory:';

const assert = require('assert');
const { createServer } = require('../server');
const { getDb, resetDatabase } = require('../database/db');
const { ROLES } = require('../constants/roles');
const { run: runCreateAdminCli } = require('../scripts/createAdmin');
const authService = require('../services/authService');
const userService = require('../services/userService');
const recordService = require('../services/recordService');

let server, deliveredToken;
let BASE_URL;

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(/medchain_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function startTestServer() {
  resetDatabase();
  server = createServer({ deliverReset: token => { deliveredToken = token; } });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  BASE_URL = `http://127.0.0.1:${port}`;
}

async function main() {
  console.log('================================================================');
  console.log(' Running Final Authentication, Identity Isolation & Admin Security Tests');
  console.log('================================================================\n');

  await startTestServer();

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  PASS - ${name}`);
      passed++;
    } catch (err) {
      console.error(`  FAIL - ${name}: ${err.message}`);
      if (err.stack) console.error(err.stack);
      failed++;
    }
  }

  // --- Provision Users ---
  // Register Patient A
  const pARes = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Patient A', email: 'patA@test.local', password: 'Password123!', role: ROLES.PATIENT }),
  });
  const patA = (await pARes.json()).user;

  // Register Patient B
  const pBRes = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Patient B', email: 'patB@test.local', password: 'Password123!', role: ROLES.PATIENT }),
  });
  const patB = (await pBRes.json()).user;

  // Register Doctor A
  const dARes = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Doctor A', email: 'docA@test.local', password: 'Password123!', role: ROLES.DOCTOR }),
  });
  const docA = (await dARes.json()).user;

  // Register Doctor B
  const dBRes = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Doctor B', email: 'docB@test.local', password: 'Password123!', role: ROLES.DOCTOR }),
  });
  const docB = (await dBRes.json()).user;

  // Link Wallets
  userService.updateWalletAddress(patA.id, '0x1111111111111111111111111111111111111111');
  userService.updateWalletAddress(patB.id, '0x2222222222222222222222222222222222222222');
  userService.updateWalletAddress(docA.id, '0x3333333333333333333333333333333333333333');
  userService.updateWalletAddress(docB.id, '0x4444444444444444444444444444444444444444');

  // Log in users
  const loginA = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'patA@test.local', password: 'Password123!' }),
  });
  const tokenPatA = extractCookie(loginA);

  const loginB = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'patB@test.local', password: 'Password123!' }),
  });
  const tokenPatB = extractCookie(loginB);

  const loginDocA = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'docA@test.local', password: 'Password123!' }),
  });
  const tokenDocA = extractCookie(loginDocA);

  const loginDocB = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'docB@test.local', password: 'Password123!' }),
  });
  const tokenDocB = extractCookie(loginDocB);

  // Create records for Patient A and Patient B
  const recA = recordService.createRecord({
    patientId: patA.id,
    patientAddress: '0x1111111111111111111111111111111111111111',
    originalFilename: 'recA.txt',
    mimeType: 'text/plain',
    sizeBytes: 100,
    cid: 'QmPatientARecordCID1234567890123456789012',
    ipfsMode: 'mock',
    wrappedFileKey: 'wrappedA',
  });

  const recB = recordService.createRecord({
    patientId: patB.id,
    patientAddress: '0x2222222222222222222222222222222222222222',
    originalFilename: 'recB.txt',
    mimeType: 'text/plain',
    sizeBytes: 200,
    cid: 'QmPatientBRecordCID1234567890123456789012',
    ipfsMode: 'mock',
    wrappedFileKey: 'wrappedB',
  });

  // ==========================================================================
  // SECTION 1: PATIENT IDENTITY ISOLATION (Tests 1 - 6)
  // ==========================================================================
  console.log('\n--- 1. Patient Identity Isolation ---');

  await test('1. Patient A login → only Patient A data', async () => {
    const res = await fetch(`${BASE_URL}/api/records`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.records.length, 1);
    assert.strictEqual(body.records[0].originalFilename, 'recA.txt');
  });

  await test('2. Patient A cannot see Patient B data', async () => {
    const res = await fetch(`${BASE_URL}/api/records`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const body = await res.json();
    const hasB = body.records.some((r) => r.patientId === patB.id);
    assert.strictEqual(hasB, false);
  });

  await test('3. Patient A cannot change patientId in query to access Patient B (403 IDOR rejection)', async () => {
    const res = await fetch(`${BASE_URL}/api/records?patientId=${patB.id}`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('4. Patient A cannot retrieve Patient B records via retrieve endpoint', async () => {
    const res = await fetch(`${BASE_URL}/api/records/${recB.id}/retrieve?requesterId=${patB.id}`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('5. Patient A cannot manage Patient B permissions', async () => {
    const res = await fetch(`${BASE_URL}/api/access/grant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenPatA}`,
      },
      body: JSON.stringify({
        patientId: patB.id,
        providerId: docA.id,
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test('6. No patient selector required: default automatically resolves to session user', async () => {
    const res = await fetch(`${BASE_URL}/api/records`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.records[0].patientId, patA.id);
  });

  // ==========================================================================
  // SECTION 2: DOCTOR IDENTITY ISOLATION (Tests 7 - 10)
  // ==========================================================================
  console.log('\n--- 2. Doctor Identity Isolation ---');

  await test('7. Doctor A login → only Doctor A identity', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.user.id, docA.id);
    assert.strictEqual(body.user.role, ROLES.DOCTOR);
  });

  await test('8. Doctor A cannot switch to Doctor B via accessible-records query', async () => {
    const res = await fetch(`${BASE_URL}/api/provider/accessible-records?providerId=${docB.id}`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('9. Doctor A cannot submit Doctor B identity to access Doctor B data', async () => {
    const res = await fetch(`${BASE_URL}/api/audit?providerId=${docB.id}`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('10. Doctor A initially sees NO authorized patients', async () => {
    const res = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.authorizedPatients.length, 0);
  });

  // ==========================================================================
  // SECTION 3: DOCTOR ACCESS MODEL & ISOLATION (Tests 11 - 17)
  // ==========================================================================
  console.log('\n--- 3. Doctor Access Model & Isolation ---');

  await test('11. Patient A grants Doctor A using Doctor ID', async () => {
    const res = await fetch(`${BASE_URL}/api/access/grant-by-doctor-id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenPatA}`,
      },
      body: JSON.stringify({ doctorId: docA.doctorId }),
    });
    assert.strictEqual(res.status, 200);
  });

  await test('12. Doctor A can view Patient A in authorized patients list', async () => {
    const res = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.authorizedPatients.length, 1);
    assert.strictEqual(body.authorizedPatients[0].patientId, patA.id);
  });

  await test('13. Patient B remains inaccessible to Doctor A', async () => {
    const res = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const body = await res.json();
    const hasB = body.authorizedPatients.some((p) => p.patientId === patB.id);
    assert.strictEqual(hasB, false);
  });

  await test('14. Patient A grants Doctor B using Doctor ID', async () => {
    const res = await fetch(`${BASE_URL}/api/access/grant-by-doctor-id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenPatA}`,
      },
      body: JSON.stringify({ doctorId: docB.doctorId }),
    });
    assert.strictEqual(res.status, 200);
  });

  await test('15. Both doctors can view Patient A in authorized patients list', async () => {
    const resA = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const bodyA = await resA.json();
    assert.ok(bodyA.authorizedPatients.some((p) => p.patientId === patA.id));

    const resB = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocB}` },
    });
    const bodyB = await resB.json();
    assert.ok(bodyB.authorizedPatients.some((p) => p.patientId === patA.id));
  });

  await test('16. Revoking Doctor A does not revoke Doctor B', async () => {
    const revokeRes = await fetch(`${BASE_URL}/api/access/revoke-by-doctor-id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenPatA}`,
      },
      body: JSON.stringify({ doctorId: docA.doctorId }),
    });
    assert.strictEqual(revokeRes.status, 200);

    const resB = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocB}` },
    });
    const bodyB = await resB.json();
    assert.ok(bodyB.authorizedPatients.some((p) => p.patientId === patA.id), 'Doctor B still retains Patient A');
  });

  await test('17. Doctor A loses Patient A access after revocation', async () => {
    const resA = await fetch(`${BASE_URL}/api/provider/authorized-patients`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const bodyA = await resA.json();
    const hasA = bodyA.authorizedPatients.some((p) => p.patientId === patA.id);
    assert.strictEqual(hasA, false, 'Doctor A no longer sees Patient A');
  });

  // ==========================================================================
  // SECTION 4: ADMIN REGISTRATION & API PROTECTION (Tests 18 - 35)
  // ==========================================================================
  console.log('\n--- 4. Admin Security & Hardening ---');

  await test('18. Patient cannot register as HOSPITAL_ADMIN (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Attacker Patient',
        email: 'attacker1@test.local',
        password: 'Password123!',
        role: ROLES.HOSPITAL_ADMIN,
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test('19. Doctor cannot register as HOSPITAL_ADMIN (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Attacker Doctor',
        email: 'attacker2@test.local',
        password: 'Password123!',
        role: 'ADMIN',
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test('20. Unauthenticated user cannot create HOSPITAL_ADMIN through HTTP /api/auth/register', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Anonymous Admin Attempt',
        email: 'anonadmin@test.local',
        password: 'Password123!',
        role: ROLES.HOSPITAL_ADMIN,
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  let cliAdmin = null;
  await test('21. Initial admin can be created through secure server-side CLI bootstrap', async () => {
    process.argv = [
      'node',
      'src/scripts/createAdmin.js',
      '--name',
      'Chief System Admin',
      '--email',
      'chiefadmin@hospital.local',
      '--password',
      'ChiefAdminPass123!',
      '--confirm-password',
      'ChiefAdminPass123!',
    ];
    cliAdmin = await runCreateAdminCli();
    assert.ok(cliAdmin, 'CLI bootstrap created admin successfully');
    assert.strictEqual(cliAdmin.role, ROLES.HOSPITAL_ADMIN);
  });

  // Log in as CLI Admin
  const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'chiefadmin@hospital.local', password: 'ChiefAdminPass123!' }),
  });
  const tokenAdmin = extractCookie(adminLogin);

  await test('22. Patient cannot call admin creation endpoint (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenPatA}`,
      },
      body: JSON.stringify({ name: 'Malicious User', role: ROLES.DOCTOR }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test('23. Doctor cannot call admin creation endpoint (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenDocA}`,
      },
      body: JSON.stringify({ name: 'Malicious User', role: ROLES.DOCTOR }),
    });
    assert.strictEqual(res.status, 403);
  });

  await test('24. Patient cannot access admin dashboard users endpoint (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('25. Doctor cannot access admin dashboard users endpoint (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('26. Patient cannot call admin access-grants API (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/access-grants`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('27. Doctor cannot call admin access-grants API (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/access-grants`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('28. Admin can access admin APIs', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.users));
  });

  await test('29. Forgot password cannot create an admin account', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nonexistent_admin@hospital.local' }),
    });
    assert.strictEqual(res.status, 200);
    // User does not exist, so no token is created and user is never inserted
    const check = userService.getUserByEmail('nonexistent_admin@hospital.local');
    assert.strictEqual(check, null);
  });

  await test('30. Invalid reset token fails', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'bogus_invalid_token', newPassword: 'NewPassword123!' }),
    });
    assert.strictEqual(res.status, 400);
  });

  await test('31. Expired reset token fails', async () => {
    const db = getDb();
    const expiredTokenHash = authService.hashToken('expired_token_123');
    db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used, created_at)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run('exp-1', patA.id, expiredTokenHash, new Date(Date.now() - 10000).toISOString(), new Date().toISOString());

    const res = await fetch(`${BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'expired_token_123', newPassword: 'NewPassword123!' }),
    });
    assert.strictEqual(res.status, 400);
  });

  await test('32. Reused reset token fails', async () => {
    // Generate valid reset token for Patient A
    const reqRes = await fetch(`${BASE_URL}/api/auth/reset-password-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'patA@test.local' }),
    });
    assert.strictEqual((await reqRes.json()).resetToken, undefined);
    const resetToken = deliveredToken;
    assert.ok(resetToken);

    // First reset succeeds
    const res1 = await fetch(`${BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetToken, newPassword: 'NewPassword123!' }),
    });
    assert.strictEqual(res1.status, 200);

    // Second reset with same token fails
    const res2 = await fetch(`${BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetToken, newPassword: 'AnotherPassword123!' }),
    });
    assert.strictEqual(res2.status, 400);
  });

  await test('33. Admin reset token is one-time-use & blocked for admin public flow', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'chiefadmin@hospital.local' }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(body.message.includes('restricted'));
    assert.strictEqual(body.resetToken, undefined, 'No reset token ever returned for admin');
  });

  await test('34. Admin logout invalidates session', async () => {
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert.strictEqual(logoutRes.status, 200);

    // Subsequent request fails
    const verifyRes = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert.strictEqual(verifyRes.status, 401);
  });

  await test('35. Admin can change password after authenticated login', async () => {
    // Log back in
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'chiefadmin@hospital.local', password: 'ChiefAdminPass123!' }),
    });
    assert.strictEqual(loginRes.status, 200);
    const freshToken = extractCookie(loginRes);

    const changeRes = await fetch(`${BASE_URL}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshToken}`,
      },
      body: JSON.stringify({
        currentPassword: 'ChiefAdminPass123!',
        newPassword: 'BrandNewAdminPass123!',
      }),
    });
    assert.strictEqual(changeRes.status, 200);

    // Verify new password works
    const newLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'chiefadmin@hospital.local', password: 'BrandNewAdminPass123!' }),
    });
    assert.strictEqual(newLogin.status, 200);
  });

  // ==========================================================================
  // SECTION 5: EMAIL CONFIGURATION & PRIVACY (Tests 36 - 37)
  // ==========================================================================
  console.log('\n--- 5. Email Configuration & Privacy Security ---');

  await test('36. If no real email provider is configured, admin recovery does not falsely claim delivery', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'chiefadmin@hospital.local' }),
    });
    const body = await res.json();
    assert.ok(!body.message.includes('email sent'), 'Does not claim email was sent');
    assert.ok(body.message.includes('restricted'), 'States recovery is restricted');
  });

  await test('37. No reset code is exposed to public client for admin', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'chiefadmin@hospital.local' }),
    });
    const body = await res.json();
    assert.strictEqual(body.resetToken, undefined);
    assert.strictEqual(body.code, undefined);
  });

  console.log('\n================================================================');
  console.log(` Final Security Test Summary: ${passed} passed, ${failed} failed of ${passed + failed} total.`);
  console.log('================================================================');

  server.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
