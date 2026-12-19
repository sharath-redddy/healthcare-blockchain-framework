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

const { parseMultipart } = require('./utils/multipart');
const { MAX_UPLOAD_SIZE_BYTES, MULTIPART_BODY_OVERHEAD_BYTES } = require('./constants/fileValidation');
const { ROLES } = require('./constants/roles');

const storage = require('./services/ipfs/ipfsService');
const operations = require('./services/blockchain/operations');
const { createGuard } = require('./middleware/httpSecurity');
const { getRecordById } = require('./services/recordService');

function mismatch(url, field, id) {
  return url.searchParams.getAll(field).some(value => value !== id);
}

function denyIdentity(res) {
  return sendJson(res, { statusCode: 403, body: { error: 'IDOR violation: identity does not match session.' } });
}

function sendJson(res, { statusCode, headers = {}, body }) {
  if (statusCode >= 500) body = { error: 'Service not configured or temporarily unavailable.' };
  const json = JSON.stringify(body);
  const responseHeaders = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(json),
    ...headers,
  };
  res.writeHead(statusCode, responseHeaders);
  res.end(json);
}

async function readJsonBody(req) {
  const bytes = await readRawBody(req, 32 * 1024);
  if (!bytes.length) return {};
  const value = JSON.parse(bytes.toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid body');
  return value;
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
        req.resume();
        reject(Object.assign(new Error('Too large'), { statusCode: 413 }));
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
  res.writeHead(statusCode, {
    'Content-Type': mimeType || 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
    'Content-Length': buffer.length,
  });
  res.end(buffer);
}

function createServer({ deliverReset, site } = {}) {
  const guard = createGuard();
  return http.createServer({ requestTimeout: 30000, headersTimeout: 15000 }, async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname } = url;
      if (site?.serve(req, res, pathname)) return;
      const denied = guard(req, res, pathname);
      if (denied) return sendJson(res, denied);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      // ---- Module 16: Authentication & Session Routes ----
      if (req.method === 'POST' && pathname === '/api/auth/register') {
        const payload = await readJsonBody(req);
        if (site && !site.invited(payload.invite)) {
          return sendJson(res, { statusCode: 403, body: { error: 'Academic registration code required.' } });
        }
        delete payload.invite;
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
        if (site || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
          return sendJson(res, { statusCode: 403, body: { error: 'Local setup only.' } });
        }
        return sendJson(res, await authRoutes.bootstrapAdmin(payload), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/reset-password-request') {
        const payload = await readJsonBody(req);
        return sendJson(res, await authRoutes.requestPasswordReset(payload, deliverReset), req);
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
        return sendJson(res, userRoutes.generateChallenge(payload, req), req);
      }

      if (req.method === 'POST' && pathname === '/api/auth/verify') {
        const payload = await readJsonBody(req);
        return sendJson(res, await userRoutes.verifySignature(payload, req), req);
      }

      // ---- Module 2: User & Role Management ----
      if (req.method === 'GET' && pathname === '/api/roles') {
        return sendJson(res, userRoutes.listRoles(), req);
      }

      if (req.method === 'GET' && pathname === '/api/users/doctors') {
        return sendJson(res, userRoutes.listDoctors(), req);
      }

      if (req.method === 'GET' && pathname === '/api/chain') {
        return sendJson(res, { statusCode: 200, body: { ...await operations.config(), storage: storage.getMode(), role: req.user.role } });
      }
      if (pathname === '/api/chain/operations' || pathname.startsWith('/api/chain/operations/')) {
        if (req.user.role !== ROLES.PATIENT) {
          return sendJson(res, { statusCode: 403, body: { error: 'Patient account required.' } });
        }
        if (req.method === 'GET' && pathname === '/api/chain/operations') {
          const pending = operations.list(req.user.id).map(operations.describe);
          return sendJson(res, { statusCode: 200, body: { pending } });
        }
        const match = pathname.match(/^\/api\/chain\/operations\/([a-f0-9-]+)$/);
        if (req.method === 'POST' && match) {
          return sendJson(res, await operations.confirm(req.user.id, match[1], await readJsonBody(req)));
        }
      }

      // ---- Module 4/5/6: medical record upload / list / verification download ----
      if (req.method === 'POST' && pathname === '/api/records/upload') {
        const rawBody = await readRawBody(req, MAX_UPLOAD_SIZE_BYTES + MULTIPART_BODY_OVERHEAD_BYTES);
        const { fields, file } = parseMultipart(rawBody, req.headers['content-type']);

        if (fields.patientId && fields.patientId !== req.user.id) return denyIdentity(res);
        const result = await recordRoutes.uploadRecord({
          patientId: req.user.id,
          filename: file ? file.filename : null,
          mimeType: file ? file.mimeType : null,
          fileBuffer: file ? file.buffer : null,
        });
        return sendJson(res, result, req);
      }

      if (req.method === 'GET' && pathname === '/api/records') {
        if (mismatch(url, 'patientId', req.user.id)) return denyIdentity(res);
        return sendJson(res, recordRoutes.listRecordsByPatient(req.user.id));
      }

      const encryptedFileMatch = pathname.match(/^\/api\/records\/([^/]+)\/encrypted-file$/);
      if (req.method === 'GET' && encryptedFileMatch) {
        const record = getRecordById(encryptedFileMatch[1]);
        if (record && record.patientId !== req.user.id) {
          return sendJson(res, { statusCode: 403, body: { error: 'Only the patient can download this file.' } });
        }
        const result = await recordRoutes.getEncryptedFileForDownload(encryptedFileMatch[1]);
        if (result.isBinary) {
          return sendBinary(res, result);
        }
        return sendJson(res, result, req);
      }

      // ---- Module 12: authorized record retrieval & decryption ----
      const decryptedFileMatch = pathname.match(/^\/api\/records\/([^/]+)\/retrieve$/);
      if (req.method === 'GET' && decryptedFileMatch) {
        if (mismatch(url, 'requesterId', req.user.id)) return denyIdentity(res);
        const result = await recordRoutes.retrieveDecryptedRecord({
          recordId: decryptedFileMatch[1],
          requesterId: req.user.id,
        });
        if (result.isBinary) {
          return sendBinary(res, result);
        }
        return sendJson(res, result, req);
      }

      // ---- Module 11: provider accessible records ----
      if (req.method === 'GET' && pathname === '/api/provider/accessible-records') {
        if (![ROLES.DOCTOR, ROLES.HOSPITAL_ADMIN].includes(req.user.role)) {
          return sendJson(res, { statusCode: 403, body: { error: 'Access forbidden: provider role required.' } });
        }
        if (mismatch(url, 'providerId', req.user.id)) return denyIdentity(res);
        return sendJson(res, await providerRoutes.getAccessibleRecords({ providerId: req.user.id }));
      }

      if (req.method === 'POST' && ['/api/access/grant', '/api/access/revoke'].includes(pathname)) {
        const payload = await readJsonBody(req);
        if (payload.patientId && payload.patientId !== req.user.id) return denyIdentity(res);
        const action = pathname.endsWith('/grant') ? accessRoutes.grantAccess : accessRoutes.revokeAccess;
        return sendJson(res, await action({ patientId: req.user.id, providerId: payload.providerId }));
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
        if (payload.patientId && payload.patientId !== req.user.id) return denyIdentity(res);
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
        if (payload.patientId && payload.patientId !== req.user.id) return denyIdentity(res);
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

        const denied = userRoutes.consumeProof(req, payload.walletAddress);
        if (denied) return sendJson(res, denied);
        const issue = await operations.validateRole(payload.walletAddress, req.user.role);
        if (issue) return sendJson(res, issue);
        return sendJson(res, userRoutes.linkWallet(walletLinkMatch[1], payload.walletAddress), req);
      }

      // ---- Module 10: dev key generation + public key lookup ----
      const keyGenMatch = pathname.match(/^\/api\/users\/([^/]+)\/keys$/);
      if (req.method === 'POST' && keyGenMatch) {
        return sendJson(res, keyRoutes.generateKeysForUser(keyGenMatch[1]), req);
      }

      const publicKeyMatch = pathname.match(/^\/api\/users\/([^/]+)\/public-key$/);
      if (req.method === 'GET' && publicKeyMatch) {
        return sendJson(res, keyRoutes.getPublicKeyForUser(publicKeyMatch[1]), req);
      }

      // ---- Module 13: audit trail query ----
      if (req.method === 'GET' && pathname === '/api/audit') {
        const field = { PATIENT: 'patientId', DOCTOR: 'providerId', HOSPITAL_ADMIN: 'adminId' }[req.user.role];
        if (mismatch(url, field, req.user.id)) return denyIdentity(res);
        return sendJson(res, auditRoutes.getAuditLogs({ [field]: req.user.id }));
      }

      if (req.method === 'GET' && ['/api/admin/users', '/api/users'].includes(pathname)) {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const adminId = req.user.id;
        return sendJson(res, adminRoutes.listUsers({ adminId }), req);
      }

      if (req.method === 'POST' && ['/api/admin/users', '/api/users'].includes(pathname)) {
        if (!req.user || req.user.role !== ROLES.HOSPITAL_ADMIN) {
          return sendJson(res, {
            statusCode: !req.user ? 401 : 403,
            body: { error: 'Access forbidden: Hospital Administrator role required.' },
          }, req);
        }
        const payload = await readJsonBody(req);
        if (payload.walletAddress) {
          const denied = userRoutes.consumeProof(req, payload.walletAddress, 'provision');
          if (denied) return sendJson(res, denied);
          const issue = await operations.validateRole(payload.walletAddress, payload.role);
          if (issue) return sendJson(res, issue);
        }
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
        const denied = userRoutes.consumeProof(req, payload.walletAddress);
        if (denied) return sendJson(res, denied);
        const issue = await operations.validateRole(payload.walletAddress, req.user.role);
        if (issue) return sendJson(res, issue);
        return sendJson(res, userRoutes.linkWallet(adminId, payload.walletAddress), req);
      }

      return sendJson(res, { statusCode: 404, body: { error: 'Not found' } }, req);
    } catch (err) {
      if (err instanceof storage.StorageError) {
        return sendJson(res, { statusCode: err.statusCode, body: { error: err.message } });
      }
      if (err.statusCode === 413) return sendJson(res, { statusCode: 413, body: { error: 'Body too large.' } });
      return sendJson(res, { statusCode: 400, body: { error: 'Invalid request.' } });
    }
  });
}

module.exports = { createServer };
