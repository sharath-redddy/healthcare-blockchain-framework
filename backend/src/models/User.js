// Module 2: User & Role Management
//
// Minimal user data structure. Intentionally has NO authentication,
// password, or session logic — that is out of scope for this module.
// walletAddress is reserved as nullable so Module 7+ (MetaMask / wallet
// linking) can attach a wallet to an existing user without changing
// this shape.

const { randomUUID } = require('crypto');
const { isValidRole } = require('../constants/roles');

class User {
  constructor({
    id,
    name,
    role,
    walletAddress = null,
    email = null,
    passwordHash = null,
    emailVerified = false,
    accountStatus = 'ACTIVE',
    failedLoginAttempts = 0,
    lockedUntil = null,
    lastLoginAt = null,
    createdAt,
    updatedAt = null,
    doctorId = null,
  }) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('User "name" is required and must be a non-empty string.');
    }
    if (!isValidRole(role)) {
      throw new Error(
        `Invalid role "${role}". Must be one of: PATIENT, DOCTOR, HOSPITAL_ADMIN.`
      );
    }

    this.id = id || randomUUID();
    this.name = name.trim();
    this.role = role;
    this.walletAddress = walletAddress;
    this.email = email ? email.trim().toLowerCase() : null;
    this.passwordHash = passwordHash;
    this.emailVerified = Boolean(emailVerified);
    this.accountStatus = accountStatus || 'ACTIVE';
    this.failedLoginAttempts = Number(failedLoginAttempts) || 0;
    this.lockedUntil = lockedUntil;
    this.lastLoginAt = lastLoginAt;
    this.createdAt = createdAt || new Date().toISOString();
    this.updatedAt = updatedAt;
    this.doctorId = this.role === 'DOCTOR' ? (doctorId ? String(doctorId).trim().toUpperCase() : null) : null;
  }

  // Sanitized view for client responses — NEVER returns passwordHash or security internals
  toJSON() { return this.toSafeProfile(); }

  toSafeProfile() {
    return {
      id: this.id,
      name: this.name,
      email: this.email,
      role: this.role,
      doctorId: this.role === 'DOCTOR' ? this.doctorId : undefined,
      walletAddress: this.walletAddress,
      emailVerified: this.emailVerified,
      accountStatus: this.accountStatus,
      lastLoginAt: this.lastLoginAt,
      createdAt: this.createdAt,
    };
  }
}

module.exports = User;
