const { randomUUID, randomBytes } = require('node:crypto');
const { getDb } = require('../database/db');
const { hashToken } = require('../services/authService');
const { createUser } = require('../services/userService');

// Seed the real SQLite session table for API suites with passwordless fixtures.
// Login, cookie issuance and revocation are tested separately through HTTP.
function sessionFor(user) {
  const token = randomBytes(32).toString('hex');
  const now = new Date().toISOString();
  getDb().prepare(`INSERT INTO sessions
    (id, user_id, token_hash, created_at, expires_at, last_activity_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), user.id, hashToken(token),
      now, new Date(Date.now() + 3600000).toISOString(), now);
  return (url, options = {}) => fetch(url, {
    ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token },
  });
}

function setupAdmin() {
  const admin = createUser({ name: 'Test operator', role: 'HOSPITAL_ADMIN' });
  return { admin, asAdmin: sessionFor(admin) };
}

async function proveWallet(request, base, wallet, purpose = 'link') {
  const post = (path, payload) => request(base + '/api/auth/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const data = { walletAddress: wallet.address, purpose };
  const { message } = await (await post('challenge', data)).json();
  const response = await post('verify', { ...data, signature: await wallet.signMessage(message) });
  if (!response.ok) throw new Error('Wallet verification failed');
}

module.exports = { sessionFor, setupAdmin, proveWallet };
