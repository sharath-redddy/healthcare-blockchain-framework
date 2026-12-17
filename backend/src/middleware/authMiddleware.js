// Module 16: Authentication & Authorization Middleware
//
// Enforces:
// - Server-side session verification via HttpOnly cookie or Bearer token
// - Role-based access control (RBAC)
// - IDOR (Insecure Direct Object Reference) prevention by strictly
//   binding operations to the authenticated user's verified identity

const authService = require('../services/authService');
const { ROLES } = require('../constants/roles');

// Helper to parse cookie header
function parseCookies(req) {
  const list = Object.create(null);
  const cookieHeader = req.headers && req.headers.cookie;
  if (!cookieHeader) return list;

  cookieHeader.split(';').forEach((cookie) => {
    const parts = cookie.split('=');
    if (parts.length >= 2) {
      try { list[parts[0].trim()] = decodeURIComponent(parts.slice(1).join('=').trim()); } catch { /* Ignore malformed cookies. */ }
    }
  });
  return list;
}

// Extracts raw session token from Cookie or Authorization header
function extractSessionToken(req) {
  // 1. Prefer HttpOnly session cookie
  const cookies = parseCookies(req);
  if (cookies.medchain_session) {
    return cookies.medchain_session;
  }

  // 2. Fall back to Authorization: Bearer <token> for API / automated testing clients
  const authHeader = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  return null;
}

/**
 * Authenticates request without throwing. Attaches user object to request if session is valid.
 */
function authenticateRequest(req) {
  const token = extractSessionToken(req);
  if (!token) {
    return null;
  }
  const user = authService.validateSession(token);
  if (user) {
    req.user = user;
    req.sessionToken = token;
  }
  return user;
}

/**
 * Enforces authenticated session. Returns { authenticated: true, user } or { statusCode: 401, body }
 */
function requireAuth(req) {
  const user = authenticateRequest(req);
  if (!user) {
    return {
      statusCode: 401,
      body: { error: 'Authentication required. Please log in with your credentials.' },
    };
  }
  return { authenticated: true, user };
}

/**
 * Enforces authenticated session AND verifies user possesses an authorized role.
 * Returns { authenticated: true, user } or 401/403.
 */
function requireRole(req, allowedRoles) {
  const authResult = requireAuth(req);
  if (!authResult.authenticated) {
    return authResult; // 401 Unauthorized
  }

  const user = authResult.user;
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  if (!roles.includes(user.role)) {
    return {
      statusCode: 403,
      body: {
        error: `Access forbidden: User role "${user.role}" is not authorized for this operation. Required: ${roles.join(', ')}.`,
      },
    };
  }

  return { authenticated: true, user };
}

/**
 * IDOR Prevention: Ensures that a resource operation targets the authenticated user's own identity,
 * unless the caller is an authenticated HOSPITAL_ADMIN.
 */
function verifyIdentityMatch(req, targetUserId) {
  const authResult = requireAuth(req);
  if (!authResult.authenticated) {
    return authResult;
  }

  const user = authResult.user;
  if (user.role === ROLES.HOSPITAL_ADMIN) {
    return { authenticated: true, user };
  }

  if (String(user.id) !== String(targetUserId)) {
    return {
      statusCode: 403,
      body: { error: 'Access denied: You are not authorized to access or modify resources belonging to another user.' },
    };
  }

  return { authenticated: true, user };
}

module.exports = {
  parseCookies,
  extractSessionToken,
  authenticateRequest,
  requireAuth,
  requireRole,
  verifyIdentityMatch,
};
