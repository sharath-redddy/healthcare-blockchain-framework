// Admin User Deletion Security & Authorization Tests
// Verifies strict RBAC, authenticated session identity enforcement,
// self-deletion protection, and audit trails for user deletion.

process.env.NODE_ENV = 'test';
process.env.ENABLE_MOCK_BLOCKCHAIN = 'true';
process.env.DB_PATH = ':memory:';

const assert = require('assert');
const { createServer } = require('../server');
const { resetDatabase, getDb } = require('../database/db');
const { ROLES } = require('../constants/roles');
const { run: runCreateAdminCli } = require('../scripts/createAdmin');
const userService = require('../services/userService');
const { AUDIT_ACTIONS } = require('../services/auditService');

let server;
let BASE_URL;

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(/medchain_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function startTestServer() {
  resetDatabase();
  server = createServer();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  BASE_URL = `http://127.0.0.1:${port}`;
}

async function main() {
  console.log('================================================================');
  console.log(' Running Admin User Deletion Security & Authorization Tests');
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

  // Bootstrap initial HOSPITAL_ADMIN
  const bootstrapAdmin = await runCreateAdminCli({
    email: 'admin1@hospital.local',
    password: 'AdminPass123!',
    name: 'Chief Admin',
  });
  assert.ok(bootstrapAdmin);
  assert.strictEqual(bootstrapAdmin.role, ROLES.HOSPITAL_ADMIN);
  const admin1User = userService.getUserByEmail('admin1@hospital.local');
  assert.ok(admin1User);
  assert.strictEqual(admin1User.role, ROLES.HOSPITAL_ADMIN);

  // Login Admin 1 and obtain session cookie
  const admin1LoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin1@hospital.local', password: 'AdminPass123!' }),
  });
  assert.strictEqual(admin1LoginRes.status, 200);
  const admin1Cookie = extractCookie(admin1LoginRes);
  assert.ok(admin1Cookie);

  // Provision Patient 1
  const pat1Res = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Patient Target', email: 'pattarget@test.local', password: 'Password123!', role: ROLES.PATIENT }),
  });
  assert.strictEqual(pat1Res.status, 201);
  const pat1User = (await pat1Res.json()).user;

  // Login Patient 1 and obtain session cookie
  const pat1LoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'pattarget@test.local', password: 'Password123!' }),
  });
  assert.strictEqual(pat1LoginRes.status, 200);
  const pat1Cookie = extractCookie(pat1LoginRes);
  assert.ok(pat1Cookie);

  // Provision Doctor 1
  const doc1Res = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Doctor Target', email: 'doctarget@test.local', password: 'Password123!', role: ROLES.DOCTOR }),
  });
  assert.strictEqual(doc1Res.status, 201);
  const doc1User = (await doc1Res.json()).user;

  // Login Doctor 1 and obtain session cookie
  const doc1LoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'doctarget@test.local', password: 'Password123!' }),
  });
  assert.strictEqual(doc1LoginRes.status, 200);
  const doc1Cookie = extractCookie(doc1LoginRes);
  assert.ok(doc1Cookie);

  // Provision Admin 2 (created by Admin 1 through admin endpoint)
  const admin2CreateRes = await fetch(`${BASE_URL}/api/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
    },
    body: JSON.stringify({ name: 'Secondary Admin', role: ROLES.HOSPITAL_ADMIN }),
  });
  assert.strictEqual(admin2CreateRes.status, 201);
  const admin2User = (await admin2CreateRes.json()).user;
  assert.strictEqual(admin2User.role, ROLES.HOSPITAL_ADMIN);

  // 1. Authenticated HOSPITAL_ADMIN can delete PATIENT
  await test('1. Authenticated HOSPITAL_ADMIN can delete PATIENT with session cookie', async () => {
    const delRes = await fetch(`${BASE_URL}/api/admin/users/${pat1User.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
      },
    });
    assert.strictEqual(delRes.status, 200);
    const body = await delRes.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.deletedUserId, pat1User.id);

    // Verify patient is deleted from database
    const userInDb = userService.getUserById(pat1User.id);
    assert.strictEqual(userInDb, null);

    // Verify audit log
    const db = getDb();
    const auditRow = db.prepare(
      'SELECT * FROM audit_events WHERE action = ? AND actor_id = ? ORDER BY timestamp DESC LIMIT 1'
    ).get(AUDIT_ACTIONS.ADMIN_USER_DELETED, admin1User.id);
    assert.ok(auditRow);
    assert.ok(auditRow.details.includes(pat1User.id));
  });

  // 2. Authenticated HOSPITAL_ADMIN can delete DOCTOR
  await test('2. Authenticated HOSPITAL_ADMIN can delete DOCTOR with session cookie', async () => {
    const delRes = await fetch(`${BASE_URL}/api/admin/users/${doc1User.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
      },
    });
    assert.strictEqual(delRes.status, 200);
    const body = await delRes.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.deletedUserId, doc1User.id);

    // Verify doctor is deleted from database
    const userInDb = userService.getUserById(doc1User.id);
    assert.strictEqual(userInDb, null);

    // Verify doctor sessions are also cleaned up
    const sessions = getDb().prepare('SELECT * FROM sessions WHERE user_id = ?').all(doc1User.id);
    assert.strictEqual(sessions.length, 0);
  });

  // 3. Authenticated HOSPITAL_ADMIN can delete another HOSPITAL_ADMIN
  await test('3. Authenticated HOSPITAL_ADMIN can delete another HOSPITAL_ADMIN', async () => {
    const delRes = await fetch(`${BASE_URL}/api/admin/users/${admin2User.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
      },
    });
    assert.strictEqual(delRes.status, 200);
    const body = await delRes.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.deletedUserId, admin2User.id);

    const userInDb = userService.getUserById(admin2User.id);
    assert.strictEqual(userInDb, null);
  });

  // 4. PATIENT receives 403 Forbidden
  await test('4. PATIENT receives 403 Forbidden when calling admin user deletion', async () => {
    // Provision a new patient to test patient authorization
    const patNew = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Patient Test', email: 'pattest2@test.local', password: 'Password123!', role: ROLES.PATIENT }),
    });
    const patUser2 = (await patNew.json()).user;

    const patLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pattest2@test.local', password: 'Password123!' }),
    });
    const patCookie2 = extractCookie(patLogin);

    const delRes = await fetch(`${BASE_URL}/api/admin/users/${patUser2.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(patCookie2)}`,
      },
    });
    assert.strictEqual(delRes.status, 403);
    const body = await delRes.json();
    assert.strictEqual(body.error, 'Access forbidden: Hospital Administrator role required.');
  });

  // 5. DOCTOR receives 403 Forbidden
  await test('5. DOCTOR receives 403 Forbidden when calling admin user deletion', async () => {
    const docNew = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Doctor Test', email: 'doctest2@test.local', password: 'Password123!', role: ROLES.DOCTOR }),
    });
    const docUser2 = (await docNew.json()).user;

    const docLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'doctest2@test.local', password: 'Password123!' }),
    });
    const docCookie2 = extractCookie(docLogin);

    const delRes = await fetch(`${BASE_URL}/api/admin/users/${docUser2.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(docCookie2)}`,
      },
    });
    assert.strictEqual(delRes.status, 403);
    const body = await delRes.json();
    assert.strictEqual(body.error, 'Access forbidden: Hospital Administrator role required.');
  });

  // 6. Unauthenticated request receives 401 Unauthorized
  await test('6. Unauthenticated request receives 401 Unauthorized', async () => {
    const delRes = await fetch(`${BASE_URL}/api/admin/users/some-user-id`, {
      method: 'DELETE',
    });
    assert.strictEqual(delRes.status, 401);
    const body = await delRes.json();
    assert.strictEqual(body.error, 'Access forbidden: Hospital Administrator role required.');
  });

  // 7. Client-supplied fake adminId cannot bypass authorization
  await test('7. Client-supplied fake adminId cannot bypass authorization', async () => {
    // Unauthenticated with ?adminId=...
    const res1 = await fetch(`${BASE_URL}/api/admin/users/some-user-id?adminId=${encodeURIComponent(admin1User.id)}`, {
      method: 'DELETE',
    });
    assert.strictEqual(res1.status, 401);

    // Patient with ?adminId=...
    const patLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pattest2@test.local', password: 'Password123!' }),
    });
    const patCookie = extractCookie(patLogin);

    const res2 = await fetch(`${BASE_URL}/api/admin/users/some-user-id?adminId=${encodeURIComponent(admin1User.id)}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(patCookie)}`,
      },
    });
    assert.strictEqual(res2.status, 403);
  });

  // 8. Client-supplied role cannot bypass authorization
  await test('8. Client-supplied role cannot bypass authorization', async () => {
    const patLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pattest2@test.local', password: 'Password123!' }),
    });
    const patCookie = extractCookie(patLogin);

    const res = await fetch(`${BASE_URL}/api/admin/users/some-user-id?role=HOSPITAL_ADMIN`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(patCookie)}`,
        'X-Role': 'HOSPITAL_ADMIN',
      },
    });
    assert.strictEqual(res.status, 403);
  });

  // 9. Current administrator cannot accidentally delete themselves
  await test('9. Current administrator cannot accidentally delete themselves (400 rejection)', async () => {
    const delSelfRes = await fetch(`${BASE_URL}/api/admin/users/${admin1User.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
      },
    });
    assert.strictEqual(delSelfRes.status, 400);
    const body = await delSelfRes.json();
    assert.strictEqual(body.error, 'Administrators cannot delete their own account.');

    // Verify admin is NOT deleted from DB
    const adminStillExists = userService.getUserById(admin1User.id);
    assert.ok(adminStillExists);
    assert.strictEqual(adminStillExists.id, admin1User.id);
  });

  // 10. DELETE request works with Authorization: Bearer header as well
  await test('10. DELETE request works with Authorization: Bearer token header', async () => {
    // Provision a doctor to delete
    const docTemp = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Doctor Temp', email: 'doctemp@test.local', password: 'Password123!', role: ROLES.DOCTOR }),
    });
    const docTempUser = (await docTemp.json()).user;

    const delRes = await fetch(`${BASE_URL}/api/admin/users/${docTempUser.id}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${admin1Cookie}`,
      },
    });
    assert.strictEqual(delRes.status, 200);
    const body = await delRes.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.deletedUserId, docTempUser.id);
  });

  // 11. Deleting a non-existent user returns 404
  await test('11. Deleting a non-existent user returns 404', async () => {
    const delRes = await fetch(`${BASE_URL}/api/admin/users/non-existent-user-id`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
      },
    });
    assert.strictEqual(delRes.status, 404);
  });

  // 12. Deleting a user cascades and revokes their active session
  await test('12. Deleting a user cascades and invalidates their active session immediately', async () => {
    // Register and login a patient
    const p = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Patient To Cascade', email: 'patcascade@test.local', password: 'Password123!', role: ROLES.PATIENT }),
    });
    const pUser = (await p.json()).user;

    const pLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'patcascade@test.local', password: 'Password123!' }),
    });
    const pCookie = extractCookie(pLogin);

    // Verify session is active
    const meBefore = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Cookie: `medchain_session=${encodeURIComponent(pCookie)}` },
    });
    assert.strictEqual(meBefore.status, 200);

    // Admin deletes the patient
    const delRes = await fetch(`${BASE_URL}/api/admin/users/${pUser.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `medchain_session=${encodeURIComponent(admin1Cookie)}`,
      },
    });
    assert.strictEqual(delRes.status, 200);

    // Verify session is now invalid (401)
    const meAfter = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Cookie: `medchain_session=${encodeURIComponent(pCookie)}` },
    });
    assert.strictEqual(meAfter.status, 401);
  });

  console.log('\n================================================================');
  console.log(` Admin User Deletion Suite: ${passed} passed, ${failed} failed of ${passed + failed} total.`);
  console.log('================================================================');

  server.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
