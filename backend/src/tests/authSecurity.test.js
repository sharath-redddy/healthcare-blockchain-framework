// Module 16: Authentication & Identity Security Test Suite
// Run with: node src/tests/authSecurity.test.js
//
// Comprehensive security verification covering:
// 1. User Registration with Argon2id password hashing
// 2. Public registration restrictions (HOSPITAL_ADMIN blocked)
// 3. Brute-force lockout and temporary backoff (5 attempts)
// 4. Server-side SQLite session management with SHA-256 hashed token storage
// 5. HttpOnly cookie and Bearer token transport
// 6. Server-side session revocation on logout
// 7. Role-Based Access Control (RBAC) across endpoints
// 8. Insecure Direct Object Reference (IDOR) identity binding
// 9. Preserved MetaMask EIP-191 challenge/verification flow
// 10. Single-use cryptographic password reset tokens

const assert = require('assert');
const crypto = require('crypto');
const { createServer } = require('../server');
const { getDb, resetDatabase } = require('../database/db');
const userService = require('../services/userService');
const authService = require('../services/authService');
const { ROLES } = require('../constants/roles');

const PORT = 4995; // Dedicated test port
const BASE_URL = `http://localhost:${PORT}`;

// Helper to extract Set-Cookie header value
function getCookieFromResponse(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(/medchain_session=([^;]+)/);
  return match ? match[1] : null;
}

async function main() {
  resetDatabase();
  let deliveredToken;
  const server = createServer({ deliverReset: token => { deliveredToken = token; } });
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
  console.log(' Running Module 16: Authentication & Identity Security Tests');
  console.log('================================================================\n');

  // ==========================================================================
  // SECTION 1: REGISTRATION & ARGON2ID HASHING (Tests 1 - 5)
  // ==========================================================================
  console.log('--- 1. Registration & Argon2id Password Hashing ---');

  await test('Registration requires valid email, name, role, and password meeting complexity', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@medchain.local',
        password: 'Password123!',
        name: 'Alice Patient',
        role: ROLES.PATIENT,
      }),
    });
    const body = await res.json();
    assert.strictEqual(res.status, 201);
    assert.strictEqual(body.user.email, 'alice@medchain.local');
    assert.strictEqual(body.user.role, ROLES.PATIENT);
    assert.strictEqual(body.user.passwordHash, undefined, 'Password hash must never be returned');
  });

  await test('Passwords in database are hashed with standard Argon2id (never plaintext)', async () => {
    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE email = ?').get('alice@medchain.local');
    assert.ok(row, 'User row exists in database');
    assert.ok(row.password_hash.startsWith('$argon2id$'), 'Hash must start with standard $argon2id$ format');
    assert.ok(!row.password_hash.includes('Password123!'), 'Plaintext password must not be present');
  });

  await test('Duplicate email registration is rejected with 409 Conflict', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@medchain.local',
        password: 'Password123!',
        name: 'Duplicate Alice',
        role: ROLES.PATIENT,
      }),
    });
    assert.strictEqual(res.status, 409);
    const body = await res.json();
    assert.ok(body.error.includes('already registered'));
  });

  await test('Registration rejects weak passwords (length < 8 or missing uppercase/number/special)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'weak@medchain.local',
        password: 'weak',
        name: 'Weak User',
        role: ROLES.PATIENT,
      }),
    });
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.ok(body.error.includes('at least 8 characters'));
  });

  await test('Public registration strictly rejects HOSPITAL_ADMIN role (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'rogueadmin@medchain.local',
        password: 'Password123!',
        name: 'Rogue Admin',
        role: ROLES.HOSPITAL_ADMIN,
      }),
    });
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('cannot be self-registered') || body.error.includes('cannot be registered publicly'));
  });

  // ==========================================================================
  // SECTION 2: LOGIN & CREDENTIAL VERIFICATION (Tests 6 - 8)
  // ==========================================================================
  console.log('\n--- 2. Login & Credential Verification ---');

  let aliceRawToken = null;

  await test('Valid login returns 200, user profile, and Set-Cookie with HttpOnly session cookie', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@medchain.local',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(res.status, 200);
    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie, 'Set-Cookie header must be sent');
    assert.ok(setCookie.includes('HttpOnly'), 'Cookie must have HttpOnly attribute');
    assert.ok(setCookie.includes('SameSite=Lax'), 'Cookie must have SameSite=Lax attribute');

    aliceRawToken = getCookieFromResponse(res);
    assert.ok(aliceRawToken && aliceRawToken.length >= 64, 'Raw session token must be high-entropy hex string');

    const body = await res.json();
    assert.strictEqual(body.authenticated, true);
    assert.strictEqual(body.user.email, 'alice@medchain.local');
  });

  await test('Email verification is case-insensitive during login', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'ALICE@MEDCHAIN.LOCAL',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(res.status, 200);
  });

  await test('Login with incorrect password returns 401 Unauthorized', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@medchain.local',
        password: 'WrongPassword123!',
      }),
    });
    assert.strictEqual(res.status, 401);
    const body = await res.json();
    assert.ok(body.error.includes('Invalid email or password'));
  });

  // ==========================================================================
  // SECTION 3: BRUTE-FORCE CONTROLS & TEMPORARY LOCKOUT (Tests 9 - 11)
  // ==========================================================================
  console.log('\n--- 3. Brute-Force Controls & Account Lockout ---');

  await test('5 consecutive failed login attempts trigger temporary lockout', async () => {
    // Register victim account
    await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'victim@medchain.local',
        password: 'Password123!',
        name: 'Victim User',
        role: ROLES.PATIENT,
      }),
    });

    // 4 failed attempts
    for (let i = 0; i < 4; i++) {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'victim@medchain.local', password: 'BadPassword' }),
      });
      assert.strictEqual(res.status, 401);
    }

    // 5th failed attempt locks the account
    const res5 = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'victim@medchain.local', password: 'BadPassword' }),
    });
    assert.strictEqual(res5.status, 423, '5th failure must return 423 Locked');
    const body5 = await res5.json();
    assert.ok(body5.error.includes('locked'));
  });

  await test('Locked account rejects even the CORRECT password during lockout period', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'victim@medchain.local',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(res.status, 423);
    const body = await res.json();
    assert.ok(body.error.includes('locked'));
  });

  await test('Successful login clears failed attempt counter', async () => {
    const db = getDb();
    // Reset victim lock directly in DB to test counter reset
    db.prepare('UPDATE users SET locked_until = NULL, failed_login_attempts = 2 WHERE email = ?').run('victim@medchain.local');

    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'victim@medchain.local',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(res.status, 200);

    const userRow = db.prepare('SELECT failed_login_attempts FROM users WHERE email = ?').get('victim@medchain.local');
    assert.strictEqual(userRow.failed_login_attempts, 0, 'Counter must be reset to 0');
  });

  // ==========================================================================
  // SECTION 4: SERVER-SIDE SQLITE SESSIONS & TOKEN HASHING (Tests 12 - 15)
  // ==========================================================================
  console.log('\n--- 4. Server-Side Hashed Sessions in SQLite ---');

  await test('SQLite sessions table stores SHA-256 HASH of session token, NEVER raw token', async () => {
    const db = getDb();
    const rows = db.prepare('SELECT token_hash FROM sessions').all();
    assert.ok(rows.length > 0, 'Sessions table has records');

    // Expected hash of aliceRawToken
    const expectedHash = crypto.createHash('sha256').update(aliceRawToken).digest('hex');
    const matchingRow = rows.find((r) => r.token_hash === expectedHash);
    assert.ok(matchingRow, 'Session hash matches SHA-256(rawToken)');

    // Ensure raw token is not stored anywhere in the database
    const rawMatch = rows.find((r) => r.token_hash === aliceRawToken);
    assert.strictEqual(rawMatch, undefined, 'Raw session token must NEVER be stored in the database');
  });

  await test('GET /api/auth/me authenticates via HttpOnly cookie', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: {
        Cookie: `medchain_session=${aliceRawToken}`,
      },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.authenticated, true);
    assert.strictEqual(body.user.email, 'alice@medchain.local');
  });

  await test('GET /api/auth/me authenticates via Authorization: Bearer <token>', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: {
        Authorization: `Bearer ${aliceRawToken}`,
      },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.authenticated, true);
    assert.strictEqual(body.user.email, 'alice@medchain.local');
  });

  await test('GET /api/auth/me with invalid or tampered token returns 401 Unauthorized', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: {
        Authorization: 'Bearer invalid_session_token_1234567890abcdef',
      },
    });
    assert.strictEqual(res.status, 401);
  });

  // ==========================================================================
  // SECTION 5: SESSION REVOCATION & LOGOUT (Tests 16 - 18)
  // ==========================================================================
  console.log('\n--- 5. Server-Side Session Revocation on Logout ---');

  await test('POST /api/auth/logout deletes server-side session from SQLite and clears cookie', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: `medchain_session=${aliceRawToken}`,
      },
    });
    assert.strictEqual(res.status, 200);
    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie.includes('Expires=Thu, 01 Jan 1970'), 'Cookie must be expired');

    // Verify session record is deleted from SQLite
    const db = getDb();
    const hash = crypto.createHash('sha256').update(aliceRawToken).digest('hex');
    const sessionRow = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(hash);
    assert.strictEqual(sessionRow, undefined, 'Session must be completely deleted from SQLite');
  });

  await test('Revoked session token cannot authenticate subsequent requests (401)', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: {
        Cookie: `medchain_session=${aliceRawToken}`,
      },
    });
    assert.strictEqual(res.status, 401);
  });

  await test('Expired sessions are rejected and pruned', async () => {
    // Create new login session
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@medchain.local', password: 'Password123!' }),
    });
    const token = getCookieFromResponse(loginRes);

    // Manually expire the session in the database
    const db = getDb();
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    db.prepare("UPDATE sessions SET expires_at = datetime('now', '-1 hour') WHERE token_hash = ?").run(hash);

    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.strictEqual(res.status, 401);
  });

  // ==========================================================================
  // SECTION 6: ROLE-BASED ACCESS CONTROL (RBAC) (Tests 19 - 22)
  // ==========================================================================
  console.log('\n--- 6. Role-Based Access Control (RBAC) ---');

  // Register Doctor and create Admin
  await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'dr.rao@medchain.local',
      password: 'Password123!',
      name: 'Dr. Rao',
      role: ROLES.DOCTOR,
    }),
  });

  // Login doctor
  const docLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'dr.rao@medchain.local', password: 'Password123!' }),
  });
  const docToken = getCookieFromResponse(docLogin);
  const docUser = (await docLogin.json()).user;

  // Login Alice
  const aliceLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@medchain.local', password: 'Password123!' }),
  });
  const aliceToken = getCookieFromResponse(aliceLogin);
  const aliceUser = (await aliceLogin.json()).user;

  process.env.ADMIN_BOOTSTRAP_TOKEN = require('node:crypto').randomBytes(32).toString('hex');
  const adminRes = await fetch(`${BASE_URL}/api/auth/bootstrap-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bootstrapToken: process.env.ADMIN_BOOTSTRAP_TOKEN,
      email: 'superadmin@medchain.local',
      password: 'SuperAdminPassword123!',
      name: 'Hospital Chief Administrator',
    }),
  });
  assert.strictEqual(adminRes.status, 201);

  const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'superadmin@medchain.local', password: 'SuperAdminPassword123!' }),
  });
  const adminToken = getCookieFromResponse(adminLogin);

  await test('Patient role cannot access provider accessible-records endpoint (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/provider/accessible-records?providerId=${docUser.id}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('Access forbidden'));
  });

  await test('Patient role cannot access hospital admin endpoints (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('Doctor role cannot access hospital admin endpoints (403 Forbidden)', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${docToken}` },
    });
    assert.strictEqual(res.status, 403);
  });

  await test('Hospital Administrator CAN access administrative user management endpoints', async () => {
    const res = await fetch(`${BASE_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.users), 'Admin can view all registered users');
  });

  // ==========================================================================
  // SECTION 7: INSECURE DIRECT OBJECT REFERENCE (IDOR) (Tests 23 - 26)
  // ==========================================================================
  console.log('\n--- 7. IDOR (Insecure Direct Object Reference) Protection ---');

  // Register Patient Bob
  const bobReg = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'bob@medchain.local',
      password: 'Password123!',
      name: 'Bob Patient',
      role: ROLES.PATIENT,
    }),
  });
  const bobUser = (await bobReg.json()).user;

  const bobLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'bob@medchain.local', password: 'Password123!' }),
  });
  const bobToken = getCookieFromResponse(bobLogin);

  await test('IDOR: Authenticated Patient Alice cannot view Patient Bob records query', async () => {
    const res = await fetch(`${BASE_URL}/api/records?patientId=${bobUser.id}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('IDOR violation'));
  });

  await test('IDOR: Authenticated Patient Alice cannot grant access using Bob patientId', async () => {
    const res = await fetch(`${BASE_URL}/api/access/grant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        patientId: bobUser.id,
        providerId: docUser.id,
      }),
    });
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('IDOR violation'));
  });

  await test('IDOR: Authenticated Patient Alice cannot revoke access using Bob patientId', async () => {
    const res = await fetch(`${BASE_URL}/api/access/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        patientId: bobUser.id,
        providerId: docUser.id,
      }),
    });
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('IDOR violation'));
  });

  await test('IDOR: Authenticated user cannot link a wallet to another user profile', async () => {
    const res = await fetch(`${BASE_URL}/api/users/${bobUser.id}/wallet`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        walletAddress: '0x1234567890123456789012345678901234567890',
      }),
    });
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(body.error.includes('IDOR violation'));
  });

  // ==========================================================================
  // SECTION 8: METAMASK WALLET-AUTH CHALLENGE PRESERVATION (Tests 27 - 28)
  // ==========================================================================
  console.log('\n--- 8. MetaMask EIP-191 Challenge Preservation ---');

  await test('POST /api/auth/challenge generates cryptographic EIP-191 challenge nonce', async () => {
    const testWallet = '0xAbCdEf1234567890AbCdEf1234567890AbCdEf12';
    const res = await fetch(`${BASE_URL}/api/auth/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + aliceToken },
      body: JSON.stringify({ walletAddress: testWallet }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(body.nonce, 'Challenge contains nonce');
    assert.ok(body.message.includes('Sign this message'), 'Challenge includes standard EIP-191 prompt');
  });

  await test('POST /api/auth/verify enforces signature verification without replacing user password auth', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + aliceToken },
      body: JSON.stringify({
        walletAddress: '0xAbCdEf1234567890AbCdEf1234567890AbCdEf12',
        signature: 'invalid_signature',
        nonce: 'non_existent_nonce',
      }),
    });
    // Should reject invalid signature with 400/401
    assert.ok(res.status >= 400);
  });

  // ==========================================================================
  // SECTION 9: CRYPTOGRAPHIC PASSWORD RESET FLOW (Tests 29 - 30)
  // ==========================================================================
  console.log('\n--- 9. Single-Use Password Reset Flow ---');

  let resetToken = null;

  await test('Password reset request generates high-entropy single-use token', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@medchain.local' }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.resetToken, undefined);
    assert.match(deliveredToken, /^[a-f0-9]{64}$/);
    resetToken = deliveredToken;
  });

  await test('Password reset consumes token and updates Argon2id password hash', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: resetToken,
        newPassword: 'NewSecurePassword123!',
      }),
    });
    assert.strictEqual(res.status, 200);

    // Old password should fail
    const oldLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@medchain.local', password: 'Password123!' }),
    });
    assert.strictEqual(oldLogin.status, 401);

    // New password should succeed
    const newLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@medchain.local', password: 'NewSecurePassword123!' }),
    });
    assert.strictEqual(newLogin.status, 200);
  });

  console.log('\n================================================================');
  console.log(` Module 16 Test Summary: ${passed} passed, ${failed} failed of ${passed + failed} total.`);
  console.log('================================================================');

  server.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
