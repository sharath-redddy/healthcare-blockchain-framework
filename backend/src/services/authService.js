const { transaction } = require('../database/migrate');
// Module 16: Production-Style Authentication & Identity Security Engine
//
// Implements:
// - Argon2id password hashing via @node-rs/argon2
// - Strict password complexity policy
// - Hashed database server-side sessions (raw token never stored in database)
// - Brute-force protection & temporary account lockout (15-minute backoff after 5 failures)
// - Controlled admin provisioning (public registration forbidden for HOSPITAL_ADMIN)
// - Password reset token architecture (cryptographically random, single-use, hashed)
// - Immutable security audit logging

const crypto = require('crypto');
const { hash, verify, Algorithm } = require('@node-rs/argon2');
const { getDb } = require('../database/db');
const userService = require('./userService');
const { ROLES, isValidRole } = require('../constants/roles');
const { auditService, AUDIT_ACTIONS, AUDIT_RESULTS } = require('./auditService');

// Argon2id configuration (memoryCost in KiB, timeCost in iterations)
const ARGON2_CONFIG = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  outputLen: 32,
  parallelism: 1,
};

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const LOCKOUT_THRESHOLD = 5; // 5 failed attempts
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes backoff
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes

// Hash raw session token with SHA-256 for persistent database storage
function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

// Password Policy Enforcement:
// - At least 8 characters
// - At least 1 lowercase letter
// - At least 1 uppercase letter
// - At least 1 digit
// - At least 1 special character
function validatePasswordStrength(password) {
  if (typeof password !== 'string') {
    return 'Password must be a string.';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one number.';
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password)) {
    return 'Password must contain at least one special character.';
  }
  return null;
}

function validateEmail(email) {
  if (typeof email !== 'string' || !email.trim()) {
    return 'Email address is required.';
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.trim())) {
    return 'Invalid email address format.';
  }
  return null;
}

/**
 * Register a new user with Argon2id hashed password
 * Public registration allows strictly PATIENT or DOCTOR. HOSPITAL_ADMIN is forbidden.
 */
async function register({ name, email, password, role }) {
  if (!name || typeof name !== 'string' || !name.trim()) {
    const err = new Error('Full name is required.');
    err.statusCode = 400;
    throw err;
  }

  const emailErr = validateEmail(email);
  if (emailErr) {
    const err = new Error(emailErr);
    err.statusCode = 400;
    throw err;
  }

  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    const err = new Error(passwordErr);
    err.statusCode = 400;
    throw err;
  }

  const normalizedRole = typeof role === 'string' ? role.trim().toUpperCase() : '';
  if (normalizedRole === ROLES.HOSPITAL_ADMIN || normalizedRole === 'ADMIN') {
    auditService.logEvent({
      action: AUDIT_ACTIONS.REGISTER_FAILED,
      actorName: name,
      actorRole: role,
      result: AUDIT_RESULTS.DENIED,
      details: 'Rejected attempt to self-register as HOSPITAL_ADMIN via public registration.',
    });
    const err = new Error('Hospital Administrator accounts cannot be self-registered. Contact system administration.');
    err.statusCode = 403;
    throw err;
  }

  if (!isValidRole(role)) {
    const err = new Error(`Invalid role "${role}". Allowed roles: PATIENT, DOCTOR.`);
    err.statusCode = 400;
    throw err;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = userService.getUserByEmail(normalizedEmail);
  if (existingUser) {
    auditService.logEvent({
      action: AUDIT_ACTIONS.REGISTER_FAILED,
      actorName: name,
      actorRole: role,
      result: AUDIT_RESULTS.FAILED,
      details: `Registration failed: Email "${normalizedEmail}" is already registered.`,
    });
    const err = new Error(`Email address "${normalizedEmail}" is already registered.`);
    err.statusCode = 409;
    throw err;
  }

  // Hash password using Argon2id
  const passwordHash = await hash(password, ARGON2_CONFIG);

  const user = userService.createUser({
    name: name.trim(),
    role,
    email: normalizedEmail,
    passwordHash,
  });

  auditService.logEvent({
    action: AUDIT_ACTIONS.REGISTER_SUCCESS,
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    patientId: user.role === ROLES.PATIENT ? user.id : null,
    result: AUDIT_RESULTS.SUCCESS,
    details: `User registered successfully with role ${user.role} (${normalizedEmail})`,
  });

  return user.toSafeProfile();
}

/**
 * Authenticate user credentials, check lockout, and issue a hashed session
 */
async function login({ email, password, expectedRole, ipAddress = null, userAgent = null }) {
  const genericError = new Error('Invalid email or password.');
  genericError.statusCode = 401;

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw genericError;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const db = getDb();

  const row = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(normalizedEmail);
  if (!row || !row.password_hash || row.account_status !== 'ACTIVE') {
    // Constant-time mitigation: perform dummy verify so timing does not leak user existence
    try {
      await verify('$argon2id$v=19$m=19456,t=2,p=1$7VVW8wKRn+rzesHTJ34z8w$9C/Rw9vCDJMi8cJzZ2Pls+hIktipfdUO/RU6PatxMfI', 'DummyPassword123!');
    } catch {}

    auditService.logEvent({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      actorName: email,
      result: AUDIT_RESULTS.FAILED,
      details: `Failed login attempt for non-existent account or account without password: ${normalizedEmail}`,
    });
    throw genericError;
  }

  // Account Lockout & Backoff Verification
  if (row.locked_until) {
    const lockedUntilTime = new Date(row.locked_until).getTime();
    const now = Date.now();
    if (lockedUntilTime > now) {
      const remainingMinutes = Math.ceil((lockedUntilTime - now) / (60 * 1000));
      auditService.logEvent({
        action: AUDIT_ACTIONS.ACCOUNT_LOCKED,
        actorId: row.id,
        actorName: row.name,
        actorRole: row.role,
        result: AUDIT_RESULTS.DENIED,
        details: `Login rejected: Account is locked for ${remainingMinutes} more minutes.`,
      });
      const lockErr = new Error(`Account is temporarily locked due to repeated failed login attempts. Please try again in ${remainingMinutes} minute(s).`);
      lockErr.statusCode = 423; // Locked
      throw lockErr;
    } else {
      // Lockout duration expired — unlock account
      db.prepare('UPDATE users SET locked_until = NULL, failed_login_attempts = 0 WHERE id = ?').run(row.id);
      row.locked_until = null;
      row.failed_login_attempts = 0;
    }
  }

  // Verify Argon2id password hash
  let passwordMatches = false;
  try {
    passwordMatches = await verify(row.password_hash, String(password));
  } catch {
    passwordMatches = false;
  }

  // Serialize the recheck and session issuance across API processes. Commit
  // failed-attempt counters before surfacing a denied login.
  const outcome = transaction(db, () => {
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id);
    if (!current || current.password_hash !== row.password_hash || current.account_status !== 'ACTIVE' ||
        Date.parse(current.locked_until) > Date.now()) return { error: genericError };
    if (!passwordMatches) {
      const newFailCount = (current.failed_login_attempts || 0) + 1;
      let lockedUntil = null;

      if (newFailCount >= LOCKOUT_THRESHOLD) {
        lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
        db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?')
          .run(newFailCount, lockedUntil, row.id);

        auditService.logEvent({
          action: AUDIT_ACTIONS.ACCOUNT_LOCKED,
          actorId: row.id,
          actorName: row.name,
          actorRole: row.role,
          result: AUDIT_RESULTS.DENIED,
          details: `Account locked for 15 minutes after ${newFailCount} failed login attempts.`,
        });

        const lockErr = new Error('Account is temporarily locked due to repeated failed login attempts. Please try again in 15 minutes.');
        lockErr.statusCode = 423;
        return { error: lockErr };
      } else {
        db.prepare('UPDATE users SET failed_login_attempts = ? WHERE id = ?').run(newFailCount, row.id);
        auditService.logEvent({
          action: AUDIT_ACTIONS.LOGIN_FAILED,
          actorId: row.id,
          actorName: row.name,
          actorRole: row.role,
          result: AUDIT_RESULTS.FAILED,
          details: `Failed password verification for user ${row.email} (Attempt ${newFailCount}/${LOCKOUT_THRESHOLD})`,
        });
        return { error: genericError };
      }
    }

    if (expectedRole !== undefined && expectedRole !== row.role) {
      throw Object.assign(new Error('Please sign in through the appropriate portal.'), { statusCode: 403 });
    }

    // Authentication succeeded: reset failure counters and record login timestamp
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?')
      .run(nowIso, row.id);

    // Generate 256-bit cryptographically secure raw session token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    // Store ONLY the SHA-256 token_hash in the database — raw token is NEVER stored in database
    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_activity_at, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(sessionId, row.id, tokenHash, nowIso, expiresAt, nowIso, ipAddress, userAgent);

    auditService.logEvent({
      action: AUDIT_ACTIONS.LOGIN_SUCCESS,
      actorId: row.id,
      actorName: row.name,
      actorRole: row.role,
      patientId: row.role === ROLES.PATIENT ? row.id : null,
      result: AUDIT_RESULTS.SUCCESS,
      details: `User logged in successfully (${row.email})`,
    });

    const safeUser = userService.getUserById(row.id).toSafeProfile();
    return {
      user: safeUser,
      token: rawToken, // Provided once to client for HttpOnly cookie / Bearer auth
      expiresAt,
    };
  });
  if (outcome.error) throw outcome.error;
  return outcome;
}

/**
 * Validate an active session using the raw session token.
 * Hashes incoming token with SHA-256 to look up active session in the database.
 */
function validateSession(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') {
    return null;
  }

  const tokenHash = hashToken(rawToken.trim());
  const db = getDb();

  const session = db.prepare(`
    SELECT s.id as session_id, s.user_id, s.expires_at, s.last_activity_at, u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);

  if (!session) {
    return null;
  }

  // Verify expiration
  if (session.account_status !== 'ACTIVE' || !(Date.parse(session.expires_at) > Date.now()) ||
      !(Date.parse(session.last_activity_at) > Date.now() - 30 * 60 * 1000)) {
    // Delete expired session
    try {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.session_id);
    } catch {}
    return null;
  }

  const touched = db.prepare('UPDATE sessions SET last_activity_at = ? WHERE id = ? AND token_hash = ?')
    .run(new Date().toISOString(), session.session_id, tokenHash);
  if (!touched.changes) return null;
  const user = userService.getUserById(session.user_id);
  return user?.accountStatus === 'ACTIVE' ? user.toSafeProfile() : null;
}

/**
 * Invalidate and revoke an active session from the database upon logout
 */
function logout(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') {
    return { success: true };
  }

  const tokenHash = hashToken(rawToken.trim());
  const db = getDb();

  const session = db.prepare('SELECT id, user_id FROM sessions WHERE token_hash = ?').get(tokenHash);
  if (session) {
    const user = userService.getUserById(session.user_id);
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);

    if (user) {
      auditService.logEvent({
        action: AUDIT_ACTIONS.LOGOUT,
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        patientId: user.role === ROLES.PATIENT ? user.id : null,
        result: AUDIT_RESULTS.SUCCESS,
        details: `User logged out; server session revoked (${user.email || user.id})`,
      });
    }
  }

  return { success: true };
}

/**
 * Secure Admin Bootstrapping
 * Local initial setup requires a configured secret and an empty admin roster.
 */
async function bootstrapAdmin({ name, email, password, bootstrapToken }) {
  const db = getDb();
  const secret = process.env.ADMIN_BOOTSTRAP_TOKEN;
  const hasAdmin = () => db.prepare("SELECT 1 FROM users WHERE role = 'HOSPITAL_ADMIN'").get();
  if (process.env.NODE_ENV === 'production' || !secret || secret.length < 32 ||
      typeof bootstrapToken !== 'string' || !crypto.timingSafeEqual(
        Buffer.from(hashToken(secret)), Buffer.from(hashToken(bootstrapToken))) || hasAdmin()) {
    throw Object.assign(new Error('Admin bootstrap forbidden.'), { statusCode: 403 });
  }

  const emailErr = validateEmail(email);
  if (emailErr) {
    const err = new Error(emailErr);
    err.statusCode = 400;
    throw err;
  }

  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    const err = new Error(passwordErr);
    err.statusCode = 400;
    throw err;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = userService.getUserByEmail(normalizedEmail);
  if (existingUser) {
    const err = new Error(`Email address "${normalizedEmail}" is already registered.`);
    err.statusCode = 409;
    throw err;
  }

  const passwordHash = await hash(password, ARGON2_CONFIG);

  return transaction(db, () => {
    if (hasAdmin()) throw Object.assign(new Error('Admin already exists.'), { statusCode: 403 });
    const admin = userService.createUser({
      name: name.trim(),
      role: ROLES.HOSPITAL_ADMIN,
      email: normalizedEmail,
      passwordHash,
    });

    auditService.logEvent({
      action: AUDIT_ACTIONS.ADMIN_USER_CREATED,
      actorId: admin.id,
      actorName: admin.name,
      actorRole: admin.role,
      result: AUDIT_RESULTS.SUCCESS,
      details: `Hospital Admin provisioned via secure bootstrap (${normalizedEmail})`,
    });

    return admin.toSafeProfile();
  });

}

/**
 * Request a single-use, cryptographically random password reset token
 */
async function requestPasswordReset(email, deliver) {
  const response = { message: 'Recovery is restricted to verified account owners. Contact the operator for a reset token.' };
  if (typeof email !== 'string' || !email.trim()) return response;
  const normalized = email.trim().toLowerCase();
  const db = getDb();
  const user = userService.getUserByEmail(normalized);
  if (!user || user.role === ROLES.HOSPITAL_ADMIN || user.accountStatus !== 'ACTIVE' || !user.passwordHash) return response;

  // Only a trusted delivery adapter can issue tokens. Public requests must
  // never cancel a token already handed to a verified account owner.
  if (typeof deliver !== 'function') return response;

  // Generate random 32-byte hex token
  const rawResetToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawResetToken);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();

  transaction(db, () => {
    db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.id);

    db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used, created_at)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run(crypto.randomUUID(), user.id, tokenHash, expiresAt, new Date().toISOString());

    auditService.logEvent({
      action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      result: AUDIT_RESULTS.SUCCESS,
      details: `Password reset requested for ${normalized}`,
    });
  });
  await deliver(rawResetToken);
  return response;
}

// Run only synchronous operations while holding the write lock.
function replacePassword(db, user, passwordHash, resetId) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (resetId) {
      const used = db.prepare(`UPDATE password_reset_tokens SET used = 1
        WHERE id = ? AND user_id = ? AND used = 0 AND expires_at > ?`)
        .run(resetId, user.id, new Date().toISOString());
      if (!used.changes) throw Object.assign(new Error('Invalid or expired password reset token.'), { statusCode: 400 });
    }
    const changed = db.prepare(`UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL
      WHERE id = ? AND password_hash = ? AND account_status = 'ACTIVE'`).run(passwordHash, user.id, user.passwordHash);
    if (!changed.changes) throw Object.assign(new Error('Account changed. Please retry.'), { statusCode: 400 });
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

async function resetPassword({ token, resetToken, newPassword }) {
  const effectiveToken = resetToken || token;
  if (!effectiveToken || typeof effectiveToken !== 'string') {
    const err = new Error('Reset token is required.');
    err.statusCode = 400;
    throw err;
  }

  const passwordErr = validatePasswordStrength(newPassword);
  if (passwordErr) {
    const err = new Error(passwordErr);
    err.statusCode = 400;
    throw err;
  }

  const tokenHash = hashToken(effectiveToken.trim());
  const db = getDb();

  const tokenRow = db.prepare(`
    SELECT * FROM password_reset_tokens
    WHERE token_hash = ? AND used = 0
  `).get(tokenHash);

  if (!tokenRow || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    const err = new Error('Invalid or expired password reset token.');
    err.statusCode = 400;
    throw err;
  }

  const user = userService.getUserById(tokenRow.user_id);
  if (!user || user.role === ROLES.HOSPITAL_ADMIN) {
    const err = new Error('User associated with reset token not found.');
    err.statusCode = 404;
    throw err;
  }

  // Hash new password using Argon2id
  const newPasswordHash = await hash(newPassword, ARGON2_CONFIG);

  replacePassword(db, user, newPasswordHash, tokenRow.id);

  auditService.logEvent({
    action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    result: AUDIT_RESULTS.SUCCESS,
    details: `Password reset successfully completed for user ${user.email || user.id}; sessions invalidated.`,
  });

  return { success: true, message: 'Password updated successfully. Please log in with your new password.' };
}

/**
 * Change password for an authenticated user
 */
async function changePassword({ userId, currentPassword, newPassword }) {
  if (!userId) {
    const err = new Error('User ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const passwordErr = validatePasswordStrength(newPassword);
  if (passwordErr) {
    const err = new Error(passwordErr);
    err.statusCode = 400;
    throw err;
  }

  const user = userService.getUserById(userId);
  if (!user || !user.passwordHash) {
    const err = new Error('User not found or has no password configured.');
    err.statusCode = 404;
    throw err;
  }

  let passwordMatches = false;
  try {
    passwordMatches = await verify(user.passwordHash, String(currentPassword));
  } catch {
    passwordMatches = false;
  }

  if (!passwordMatches) {
    const err = new Error('Current password is incorrect.');
    err.statusCode = 401;
    throw err;
  }

  const newPasswordHash = await hash(newPassword, ARGON2_CONFIG);
  const db = getDb();
  replacePassword(db, user, newPasswordHash);

  auditService.logEvent({
    action: 'PASSWORD_CHANGED',
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    result: AUDIT_RESULTS.SUCCESS,
    details: `Password changed successfully by authenticated user ${user.id} (${user.email || ''})`,
  });

  return { success: true, message: 'Password changed successfully.' };
}

module.exports = {
  validatePasswordStrength,
  validateEmail,
  register,
  login,
  validateSession,
  logout,
  bootstrapAdmin,
  requestPasswordReset,
  resetPassword,
  changePassword,
  hashToken,
  SESSION_TTL_MS,
  LOCKOUT_THRESHOLD,
  LOCKOUT_DURATION_MS,
};
