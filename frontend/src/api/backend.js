import { API_BASE_URL } from './origin';
import { finishOperation, networkInfo } from './transactions';
import { clearPendingLink, proveWallet, ensureWalletRole } from '../services/web3Service';

function apiFetch(url, options) {
  return fetch(url, { ...options, credentials: 'include' });
}

// Module 2: User & Role Management
// Module 4/6: Medical Record Upload & Listing
// Module 9: Access Control & Wallet Linking
// Module 10: Asymmetric Keys
// Module 11: Provider Accessible Records
// Module 12: Record Retrieval & Decryption
// Module 13: Audit Trail

export async function fetchRoles() {
  const res = await apiFetch(`${API_BASE_URL}/api/roles`);
  if (!res.ok) throw new Error('Failed to fetch roles from backend.');
  return res.json();
}

export async function registerUser({ name, role }) {
  const res = await apiFetch(`${API_BASE_URL}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, role }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to register user.');
  }
  return body.user;
}

export async function fetchUsers() {
  const res = await apiFetch(`${API_BASE_URL}/api/users`);
  if (!res.ok) throw new Error('Failed to fetch users from backend.');
  return res.json();
}

export async function fetchDoctors() {
  const res = await apiFetch(`${API_BASE_URL}/api/users/doctors`);
  if (!res.ok) throw new Error('Failed to fetch doctors from backend.');
  const body = await res.json();
  return body.doctors || [];
}

// ---------------------------------------------------------------------
// Modules 4/6: medical record upload + metadata listing
// ---------------------------------------------------------------------

export async function uploadRecord({ patientId, file }) {
  const formData = new FormData();
  formData.append('patientId', patientId);
  formData.append('file', file);

  const res = await apiFetch(`${API_BASE_URL}/api/records/upload`, {
    method: 'POST',
    body: formData,
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to upload record.');
  }
  const result = await finishOperation(body, 'addRecord');
  return { ...result.record, mode: result.mode };
}

export async function fetchRecordsForPatient(patientId) {
  const res = await apiFetch(`${API_BASE_URL}/api/records?patientId=${encodeURIComponent(patientId)}`);
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch records.');
  }
  return body.records;
}

export function encryptedFileDownloadUrl(recordId) {
  return `${API_BASE_URL}/api/records/${recordId}/encrypted-file`;
}

// ---------------------------------------------------------------------
// Module 9: patient-centric grant/revoke access + wallet linking
// ---------------------------------------------------------------------

export async function linkWallet({ userId, walletAddress }) {
  await proveWallet(walletAddress);
  await ensureWalletRole(await networkInfo(), walletAddress);
  const res = await apiFetch(`${API_BASE_URL}/api/users/${userId}/wallet`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ walletAddress }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to link wallet address.');
  }
  return body.user;
}

export async function grantAccess({ patientId, providerId }) {
  const res = await apiFetch(`${API_BASE_URL}/api/access/grant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ patientId, providerId }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to grant access.');
  }
  return finishOperation(body, 'grantAccess');
}

export async function revokeAccess({ patientId, providerId }) {
  const res = await apiFetch(`${API_BASE_URL}/api/access/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ patientId, providerId }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to revoke access.');
  }
  return finishOperation(body, 'revokeAccess');
}

export async function fetchAccessStatus({ patientId, providerId }) {
  const res = await apiFetch(`${API_BASE_URL}/api/access/${patientId}/${providerId}`);
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch access status.');
  }
  return body;
}

// ---------------------------------------------------------------------
// Module 10: RSA Key Pair generation & Public Key lookup
// ---------------------------------------------------------------------

export async function generateKeysForUser(userId) {
  const res = await apiFetch(`${API_BASE_URL}/api/users/${userId}/keys`, {
    method: 'POST',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to generate keys for user.');
  }
  return body;
}

export async function fetchUserPublicKey(userId) {
  const res = await apiFetch(`${API_BASE_URL}/api/users/${userId}/public-key`);
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch public key.');
  }
  return body;
}

// ---------------------------------------------------------------------
// Module 11: Provider Accessible Records
// ---------------------------------------------------------------------

export async function fetchAccessibleRecords({ providerId }) {
  const res = await apiFetch(`${API_BASE_URL}/api/provider/accessible-records?providerId=${encodeURIComponent(providerId)}`);
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch accessible records.');
  }
  return body;
}

// ---------------------------------------------------------------------
// Module 12: Authorized Record Retrieval and Decryption
// ---------------------------------------------------------------------

export function decryptedFileDownloadUrl(recordId, requesterId) {
  return `${API_BASE_URL}/api/records/${recordId}/retrieve?requesterId=${encodeURIComponent(requesterId)}`;
}

export async function downloadDecryptedRecord({ recordId, requesterId, defaultFilename = 'medical-record' }) {
  const url = decryptedFileDownloadUrl(recordId, requesterId);
  const res = await apiFetch(url);
  if (!res.ok) {
    const errorJson = await res.json().catch(() => ({}));
    throw new Error(errorJson.error || `Failed to retrieve decrypted record (HTTP ${res.status}).`);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition');
  let filename = defaultFilename;
  if (disposition && disposition.includes('filename=')) {
    const match = disposition.match(/filename="?([^";]+)"?/);
    if (match && match[1]) filename = decodeURIComponent(match[1]);
  }

  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(blobUrl);
  return { filename, sizeBytes: blob.size };
}

// ---------------------------------------------------------------------
// Module 13: Audit Trail & Admin Governance
// ---------------------------------------------------------------------

export async function fetchAuditLogs({ patientId, providerId, adminId } = {}) {
  const params = new URLSearchParams();
  if (patientId) params.append('patientId', patientId);
  if (providerId) params.append('providerId', providerId);
  if (adminId) params.append('adminId', adminId);

  const res = await apiFetch(`${API_BASE_URL}/api/audit?${params.toString()}`, {
    credentials: 'include',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch audit logs.');
  }
  return body.events;
}

export async function adminListUsers() {
  const res = await apiFetch(`${API_BASE_URL}/api/admin/users`, {
    credentials: 'include',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to list users.');
  }
  return body.users;
}

export async function adminRegisterUser({ name, role, walletAddress }) {
  if (walletAddress?.trim()) {
    await proveWallet(walletAddress.trim(), 'provision');
    await ensureWalletRole(await networkInfo(), walletAddress.trim(), role);
  }
  const res = await apiFetch(`${API_BASE_URL}/api/admin/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ name, role, walletAddress: walletAddress?.trim() || null }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to register user.');
  }
  return body.user;
}

export async function adminDeleteUser({ userId }) {
  const res = await apiFetch(
    `${API_BASE_URL}/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
    }
  );
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to delete user.');
  }
  return body;
}

export async function adminFetchAccessGrants() {
  const res = await apiFetch(`${API_BASE_URL}/api/admin/access-grants`, {
    credentials: 'include',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch access grants.');
  }
  return body.accessGrants;
}

export async function adminLinkWallet({ adminId, walletAddress }) {
  await proveWallet(walletAddress);
  await ensureWalletRole(await networkInfo(), walletAddress);
  const res = await apiFetch(`${API_BASE_URL}/api/admin/link-wallet`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ adminId, walletAddress }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to link admin wallet.');
  }
  return body.user;
}

// ---------------------------------------------------------------------
// Module 16: Authentication & Identity Security Endpoints
// ---------------------------------------------------------------------

export async function authRegister({ name, email, password, role, invite }) {
  const res = await apiFetch(`${API_BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ name, email, password, role, invite }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to register account.');
  }
  return body.user;
}

export async function authLogin({ email, password, expectedRole }) {
  const res = await apiFetch(`${API_BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, password, expectedRole }),
  });
  const body = await res.json();
  if (!res.ok) {
    const err = new Error(body.error || 'Login failed.');
    err.status = res.status;
    throw err;
  }
  return body;
}

export async function authMe() {
  const res = await apiFetch(`${API_BASE_URL}/api/auth/me`, {
    credentials: 'include',
  });
  if (!res.ok) return null;
  const body = await res.json();
  return body.user;
}

export async function authLogout() {
  clearPendingLink();
  const res = await apiFetch(`${API_BASE_URL}/api/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('Logout failed on server.');
  }
  return res.json();
}

export async function authBootstrapAdmin({ adminSecretKey, email, password, name }) {
  const res = await apiFetch(`${API_BASE_URL}/api/auth/bootstrap-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ bootstrapToken: adminSecretKey, email, password, name }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to bootstrap hospital administrator.');
  }
  return body.user;
}

export async function authRequestPasswordReset({ email }) {
  const res = await apiFetch(`${API_BASE_URL}/api/auth/reset-password-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to request password reset.');
  }
  return body;
}

export async function authResetPassword({ token, newPassword }) {
  const res = await apiFetch(`${API_BASE_URL}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ token, newPassword }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to reset password.');
  }
  return body;
}

// ---------------------------------------------------------------------
// Doctor ID & Patient-Controlled Doctor Access
// ---------------------------------------------------------------------

export async function verifyDoctorById(doctorId) {
  const res = await apiFetch(`${API_BASE_URL}/api/doctors/${encodeURIComponent(doctorId)}`, {
    credentials: 'include',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Doctor not found.');
  }
  return body.doctor;
}

export async function grantAccessByDoctorId({ doctorId, walletAddress }) {
  const res = await apiFetch(`${API_BASE_URL}/api/access/grant-by-doctor-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ doctorId }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to grant access to doctor.');
  }
  return finishOperation(body, 'grantAccess', walletAddress);
}

export async function revokeAccessByDoctorId({ doctorId, walletAddress }) {
  const res = await apiFetch(`${API_BASE_URL}/api/access/revoke-by-doctor-id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ doctorId }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to revoke doctor access.');
  }
  return finishOperation(body, 'revokeAccess', walletAddress);
}

export async function fetchPatientAuthorizedDoctors() {
  const res = await apiFetch(`${API_BASE_URL}/api/access/patient-authorized-doctors`, {
    credentials: 'include',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch authorized doctors.');
  }
  return body.authorizedDoctors || [];
}

export async function fetchAuthorizedPatientsForDoctor() {
  const res = await apiFetch(`${API_BASE_URL}/api/provider/authorized-patients`, {
    credentials: 'include',
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Failed to fetch authorized patients.');
  }
  return body.authorizedPatients || [];
}


