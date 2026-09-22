// Module 2: User & Role Management
// Module 4/5/6: Medical Record Upload + AES-256 Encryption + IPFS
// Module 9: Access Control
// Module 10: Key Exchange
// Module 11: Provider Access
// Module 12: Record Retrieval & Decryption
// Module 13: Audit Trail
// Module 14: Security Hardening
// Module 16: Authentication & Identity Security

const http = require('http');
const { URL } = require('url');
const userRoutes = require('./routes/userRoutes');
const recordRoutes = require('./routes/recordRoutes');
const accessRoutes = require('./routes/accessRoutes');
const keyRoutes = require('./routes/keyRoutes');
const providerRoutes = require('./routes/providerRoutes');
const auditRoutes = require('./routes/auditRoutes');
const adminRoutes = require('./routes/adminRoutes');
const authRoutes = require('./routes/authRoutes');
const authMiddleware = require('./middleware/authMiddleware');
const { parseMultipart } = require('./utils/multipart');
const { MAX_UPLOAD_SIZE_BYTES, MULTIPART_BODY_OVERHEAD_BYTES } = require('./constants/fileValidation');
const { ROLES } = require('./constants/roles');

function setCorsHeaders(req, res) {
  const origin = (req && req.headers && req.headers.origin) || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  if (origin !== '*') {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cookie');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
}

function sendJson(res, { statusCode, headers = {}, body }, req = null) {
  setCorsHeaders(req || res.req, res);
  const json = JSON.stringify(body);
  const responseHeaders = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(json),
    ...headers,
  };
  res.writeHead(statusCode, responseHeaders);
  res.end(json);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Request body must be valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        req.destroy();
        reject(new Error(`Request body exceeds maximum allowed size of ${maxBytes} bytes.`));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function sendBinary(res, { statusCode, filename, buffer, mimeType }) {
  setCorsHeaders(null, res);
  res.writeHead(statusCode, {
    'Content-Type': mimeType || 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
    'Content-Length': buffer.length,
  });
  res.end(buffer);
}

function createServer() {
  return http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      setCorsHeaders(req, res);
      res.writeHead(204);
      return res.end();
    }

    const url = new URL(req.url, `http://${req.headers.host}`);
    const { pathname } = url;

    // Optional session authentication: populates req.user if a valid session exists
    authMiddleware.authenticateRequest(req);

    // Check if client supplied an auth token/cookie that is invalid or expired
    const hasToken = Boolean(authMiddleware.extractSessionToken(req));
    const tokenInvalid = hasToken && !req.user;

    try {
      // ---- Module 16: Authentication & Session Routes ----
      if (req.method === 'POST' && pathname === '/api/auth/register') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.register(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.login(payload, req), req);
      }

      if (req.method === 'GET' && pathname === '/api/auth/me') {
        return sendJson(res, await authRoutes.getCurrentUser(req), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        return sendJson(res, await authRoutes.logout(req), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/bootstrap-admin') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.bootstrapAdmin(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/reset-password-request') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.requestPasswordReset(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.resetPassword(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/change-password') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.changePassword(payload, req), req);
      }

      // ---- MetaMask Wallet Authentication (signed-challenge flow) ----
      if (req.method === 'POST' && pathname === '/api/auth/challenge') {
        const payload = await readJsonBody(req);
        return sendJson(res, userRoutes.generateChallenge(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/verify') {
        const payload = await readJsonBody(req);
        return sendJson(res, await userRoutes.verifySignature(payload), req);
      }

      // If client supplied an invalid/expired token on any protected clinical route, reject with 401
      if (tokenInvalid && (
        pathname.startsWith('/api/provider') ||
        pathname.startsWith('/api/admin') ||
        pathname.match(/^\/api\/records\/[^/]+\/retrieve$/)
      )) {
        return sendJson(res, {
          statusCode: 401,
          body: { error: 'Invalid or expired session. Please log in again.' },
        }, req);
      }

      // ---- Module 2: User & Role Management ----
      if (req.method === 'GET' && pathname === '/api/roles') {
        return sendJson(res, userRoutes.listRoles(), req);
      }

      if (req.method === 'POST' && pathname === '/api/users') {
        const payload = await readJsonBody(req);
        return sendJson(res, userRoutes.createUser(payload), req);
      }

      if (req.method === 'GET' && pathname === '/api/users') {
        return sendJson(res, userRoutes.listUsers(), req);
      }

      if (req.method === 'GET' && pathname === '/api/users/doctors') {
        return sendJson(res, userRoutes.listDoctors(), req);
      }

      // ---- Module 4/5/6: medical record upload / list / verification download ----
      if (req.method === 'POST' && pathname === '/api/records/upload') {
        const rawBody = await readRawBody(req, MAX_UPLOAD_SIZE_BYTES + MULTIPART_BODY_OVERHEAD_BYTES);
        const { fields, file } = parseMultipart(rawBody, req.headers['content-type']);

        // IDOR Protection: If authenticated as PATIENT, enforce patientId match
        let targetPatientId = fields.patientId;
        if (req.user) {
          if (req.user.role === ROLES.PATIENT) {
            if (fields.patientId && String(fields.patientId) !== String(req.user.id)) {
              return sendJson(res, {
                statusCode: 403,
                body: { error: 'IDOR violation: Cannot upload records on behalf of another patient.' },
              }, req);
            }
            targetPatientId = req.user.id;
          }
        }

        const result = await recordRoutes.uploadRecord({
          patientId: targetPatientId,
          filename: file ? file.filename : null,
          mimeType: file ? file.mimeType : null,
          fileBuffer: file ? file.buffer : null,
        });
        return sendJson(res, result, req);
      }

      if (req.method === 'GET' && pathname === '/api/records') {
        let patientId = url.searchParams.get('patientId');

        // IDOR & RBAC Protection: If authenticated
        if (req.user) {
          if (req.user.role === ROLES.PATIENT) {
            if (patientId && String(patientId) !== String(req.user.id)) {
              return sendJson(res, {
                statusCode: 403,
                body: { error: 'IDOR violation: Cannot view records of another patient.' },
              }, req);
            }
            patientId = req.user.id;
          } else if (req.user.role === ROLES.DOCTOR) {
            return sendJson(res, {
              statusCode: 403,
              body: { error: 'Access forbidden: Doctors must access clinical records through the provider accessible-records endpoint.' },
            }, req);
          }
        }

        return sendJson(res, recordRoutes.listRecordsByPatient(patientId), req);
      }

      const encryptedFileMatch = pathname.match(/^\/api\/records\/([^/]+)\/encrypted-file$/);
      if (req.method === 'GET' && encryptedFileMatch) {
        const result = await recordRoutes.getEncryptedFileForDownload(encryptedFileMatch[1]);
        if (result.isBinary) {
          return sendBinary(res, result);
        }
        return sendJson(res, result, req);
      }

      // ---- Module 12: authorized record retrieval & decryption ----
      const decryptedFileMatch = pathname.match(/^\/api\/records\/([^/]+)\/retrieve$/);
      if (req.method === 'GET' && decryptedFileMatch) {
        let requesterId = url.searchParams.get('requesterId');

        // IDOR Protection: If authenticated, derive identity from session
        if (req.user) {
          if (requesterId && String(requesterId) !== String(req.user.id) && req.user.role !== ROLES.HOSPITAL_ADMIN) {
            return sendJson(res, {
              statusCode: 403,
              body: { error: 'IDOR violation: Cannot request decryption using another user identity.' },
            }, req);
          }
          requesterId = req.user.id;
        }

        const result = await recordRoutes.retrieveDecryptedRecord({
          recordId: decryptedFileMatch[1],
          requesterId,
        });
        if (result.isBinary) {
          return sendBinary(res, result);
        }
        return sendJson(res, result, req);
      }

      // ---- Module 11: provider accessible records ----
      if (req.method === 'GET' && pathname === '/api/provider/accessible-records') {
        let providerId = url.searchParams.get('providerId');

        // RBAC & IDOR Protection: If authenticated
        if (req.user) {
          if (req.user.role !== ROLES.DOCTOR && req.user.role !== ROLES.HOSPITAL_ADMIN) {
            return sendJson(res, {
              statusCode: 403,
              body: { error: `Access forbidden: Role "${req.user.role}" cannot access provider clinical records.` },
            }, req);
          }
          if (req.user.role === ROLES.DOCTOR) {
            if (providerId && String(providerId) !== String(req.user.id)) {
              return sendJson(res, {
                statusCode: 403,
                body: { error: 'IDOR violation: Cannot view accessible records for another healthcare provider.' },
              }, req);
            }
            providerId = req.user.id;
          }
        }

        return sendJson(res, await providerRoutes.getAccessibleRecords({ providerId }), req);
      }

      // ---- Module 9: patient-centric grant/revoke access ----
      if (req.method === 'POST' && pathname === '/api/access/grant') {
        const payload = await readJsonBody(req);

        // IDOR Protection: If authenticated as PATIENT, enforce patientId match
        if (req.user && req.user.role === ROLES.PATIENT) {
          if (payload.patientId && String(payload.patientId) !== String(req.user.id)) {
            return sendJson(res, {
              statusCode: 403,
              body: { error: 'IDOR violation: Cannot grant access on behalf of another patient.' },
            }, req);
          }
          payload.patientId = req.user.id;
        }

        return sendJson(res, await accessRoutes.grantAccess(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/access/revoke') {
        const payload = await readJsonBody(req);

        // IDOR Protection: If authenticated as PATIENT, enforce patientId match
        if (req.user && req.user.role === ROLES.PATIENT) {
          if (payload.patientId && String(payload.patientId) !== String(req.user.id)) {
            return sendJson(res, {
              statusCode: 403,
              body: { error: 'IDOR violation: Cannot revoke access on behalf of another patient.' },
            }, req);
          }
          payload.patientId = req.user.id;
        }

        return sendJson(res, await accessRoutes.revokeAccess(payload), req);
      }

      const accessStatusMatch = pathname.match(/^\/api\/access\/([^/]+)\/([^/]+)$/);
      if (req.method === 'GET' && accessStatusMatch) {
        const result = await accessRoutes.getAccessStatus({
          patientId: accessStatusMatch[1],
          providerId: accessStatusMatch[2],
        });
        return sendJson(res, result, req);
      }

      // ---- Doctor ID Discovery & Patient-Controlled Doctor Access ----
      const doctorIdMatch = pathname.match(/^\/api\/doctors\/([^/]+)$/);
      if (req.method === 'GET' && doctorIdMatch) {
        return sendJson(res, accessRoutes.getDoctorPublicInfo(doctorIdMatch[1]), req);
      }

      if (req.method === 'POST' && pathname === '/api/access/grant-by-doctor-id') {
        if (!req.user) {
          return sendJson(res, { statusCode: 401, body: { error: 'Authentication required.' } }, req);
        }
        if (req.user.role !== ROLES.PATIENT) {
          return sendJson(res, { statusCode: 403, body: { error: 'Only patients can grant doctor access.' } }, req);
        }
        const payload = await readJsonBody(req);
        return sendJson(res, await accessRoutes.grantAccessByDoctorId({
          patientId: req.user.id,
          doctorId: payload.doctorId,
        }), req);
      }

      if (req.method === 'POST' && pathname === '/api/access/revoke-by-doctor-id') {
        if (!req.user) {
          return sendJson(res, { statusCode: 401, body: { error: 'Authentication required.' } }, req);
        }
        if (req.user.role !== ROLES.PATIENT) {
          return sendJson(res, { statusCode: 403, body: { error: 'Only patients can revoke doctor access.' } }, req);
        }
        const payload = await readJsonBody(req);
        return sendJson(res, await accessRoutes.revokeAccessByDoctorId({
          patientId: req.user.id,
          doctorId: payload.doctorId,
        }), req);
      }

      if (req.method === 'GET' && pathname === '/api/access/patient-authorized-doctors') {
        if (!req.user) {
          return sendJson(res, { statusCode: 401, body: { error: 'Authentication required.' } }, req);
        }
        if (req.user.role !== ROLES.PATIENT && req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, { statusCode: 403, body: { error: 'Access forbidden: Only patients or administrators can view authorized doctors.' } }, req);
        }
        return sendJson(res, await accessRoutes.getPatientAuthorizedDoctors(req.user.id), req);
      }

      if (req.method === 'GET' && pathname === '/api/provider/authorized-patients') {
        if (!req.user) {
          return sendJson(res, { statusCode: 401, body: { error: 'Authentication required.' } }, req);
        }
        if (req.user.role !== ROLES.DOCTOR && req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, { statusCode: 403, body: { error: 'Access forbidden: Only doctors may view authorized patients.' } }, req);
        }
        return sendJson(res, await accessRoutes.getAuthorizedPatientsForDoctor(req.user.id), req);
      }

      // ---- Module 9: link a wallet address onto an existing user ----
      const walletLinkMatch = pathname.match(/^\/api\/users\/([^/]+)\/wallet$/);
      if (req.method === 'POST' && walletLinkMatch) {
        const payload = await readJsonBody(req);

        // IDOR: verifyIdentityMatch
        if (req.user && req.user.role !== ROLES.HOSPITAL_ADMIN && String(req.user.id) !== String(walletLinkMatch[1])) {
          return sendJson(res, {
            statusCode: 403,
            body: { error: 'IDOR violation: Cannot link wallet to another user profile.' },
          }, req);
        }

        return sendJson(res, userRoutes.linkWallet(walletLinkMatch[1], payload.walletAddress), req);
      }

      // ---- Module 10: dev key generation + public key lookup ----
      const keyGenMatch = pathname.match(/^\/api\/users\/([^/]+)\/keys$/);
      if (req.method === 'POST' && keyGenMatch) {
        if (req.user && req.user.role !== ROLES.HOSPITAL_ADMIN && String(req.user.id) !== String(keyGenMatch[1])) {
          return sendJson(res, {
            statusCode: 403,
            body: { error: 'IDOR violation: Cannot generate keys for another user profile.' },
          }, req);
        }
        return sendJson(res, keyRoutes.generateKeysForUser(keyGenMatch[1]), req);
      }

      const publicKeyMatch = pathname.match(/^\/api\/users\/([^/]+)\/public-key$/);
      if (req.method === 'GET' && publicKeyMatch) {
        return sendJson(res, keyRoutes.getPublicKeyForUser(publicKeyMatch[1]), req);
      }

      // ---- Module 13: audit trail query ----
      if (req.method === 'GET' && pathname === '/api/audit') {
        let patientId = url.searchParams.get('patientId');
        let providerId = url.searchParams.get('providerId');
        let adminId = url.searchParams.get('adminId');

        if (req.user) {
          if (req.user.role === ROLES.PATIENT) {
            if (patientId && String(patientId) !== String(req.user.id)) {
              return sendJson(res, {
                statusCode: 403,
                body: { error: 'IDOR violation: Cannot view audit trail of another patient.' },
              }, req);
            }
            patientId = req.user.id;
            providerId = null;
            adminId = null;
          } else if (req.user.role === ROLES.DOCTOR) {
            if (providerId && String(providerId) !== String(req.user.id)) {
              return sendJson(res, {
                statusCode: 403,
                body: { error: 'IDOR violation: Cannot view audit trail of another doctor.' },
              }, req);
            }
            providerId = req.user.id;
            patientId = null;
            adminId = null;
          } else if (req.user.role === ROLES.HOSPITAL_ADMIN) {
            adminId = req.user.id;
          }
        }
        return sendJson(res, auditRoutes.getAuditLogs({ patientId, providerId, adminId }), req);
      }

      // ---- Module 13 / Admin Governance: User management & Access grants oversight ----
      if (req.method === 'GET' && pathname === '/api/admin/users') {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const adminId = req.user.id;
        return sendJson(res, adminRoutes.listUsers({ adminId }), req);
      }

      if (req.method === 'POST' && pathname === '/api/admin/users') {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const payload = await readJsonBody(req);
        const adminId = req.user.id;
        return sendJson(
          res,
          adminRoutes.createUser({
            adminId,
            name: payload.name,
            role: payload.role,
            walletAddress: payload.walletAddress,
          }),
          req
        );
      }

      const adminUserDeleteMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (req.method === 'DELETE' && adminUserDeleteMatch) {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const adminId = req.user.id;
        const targetUserId = adminUserDeleteMatch[1];
        if (adminId === targetUserId) {
          return sendJson(res, {
            statusCode: 400,
            body: { error: 'Administrators cannot delete their own account.' },
          }, req);
        }
        return sendJson(res, adminRoutes.deleteUser({ adminId, userId: targetUserId }), req);
      }

      if (req.method === 'GET' && pathname === '/api/admin/access-grants') {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const adminId = req.user.id;
        return sendJson(res, adminRoutes.listAccessGrants({ adminId }), req);
      }

      if (req.method === 'POST' && pathname === '/api/admin/link-wallet') {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const payload = await readJsonBody(req);
        const adminId = req.user.id;
        return sendJson(res, userRoutes.linkWallet(adminId, payload.walletAddress), req);
      }

      return sendJson(res, { statusCode: 404, body: { error: 'Not found' } }, req);
    } catch (err) {
      return sendJson(res, { statusCode: 400, body: { error: err.message || 'Bad request' } }, req);
    }
  });
}

module.exports = { createServer };
