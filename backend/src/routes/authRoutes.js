// Module 16: Authentication HTTP Route Handlers
// Transport-agnostic handlers returning { statusCode, headers?, body }

const authService = require('../services/authService');
const { extractSessionToken, authenticateRequest, requireAuth } = require('../middleware/authMiddleware');

function createSessionCookieHeader(token, maxAgeSeconds = 86400) {
  const isProd = process.env.NODE_ENV === 'production';
  const secureFlag = isProd ? '; Secure' : '';
  return `medchain_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

function createExpiredCookieHeader() {
  const isProd = process.env.NODE_ENV === 'production';
  const secureFlag = isProd ? '; Secure' : '';
  return `medchain_session=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`;
}

async function register(payload) {
  try {
    const user = await authService.register(payload);
    return {
      statusCode: 201,
      body: {
        message: 'Account registered successfully.',
        user,
      },
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 400,
      body: { error: err.statusCode ? err.message : 'Unable to complete request.' },
    };
  }
}

async function login(payload, req) {
  try {
    const ipAddress = req.socket && req.socket.remoteAddress;
    const userAgent = req.headers && req.headers['user-agent'];

    const { user, token, expiresAt } = await authService.login({
      email: payload.email,
      password: payload.password,
      expectedRole: payload.expectedRole,
      ipAddress,
      userAgent,
    });

    return {
      statusCode: 200,
      headers: {
        'Set-Cookie': createSessionCookieHeader(token),
      },
      body: {
        authenticated: true,
        user,

        expiresAt,
      },
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 401,
      body: { error: err.statusCode ? err.message : 'Unable to complete request.' },
    };
  }
}

async function getCurrentUser(req) {
  const authResult = requireAuth(req);
  if (!authResult.authenticated) {
    return authResult;
  }
  return {
    statusCode: 200,
    body: {
      authenticated: true,
      user: authResult.user,
    },
  };
}

async function logout(req) {
  const token = extractSessionToken(req);
  if (token) {
    authService.logout(token);
  }

  return {
    statusCode: 200,
    headers: {
      'Set-Cookie': createExpiredCookieHeader(),
    },
    body: {
      authenticated: false,
      message: 'Logged out successfully.',
    },
  };
}

async function bootstrapAdmin(payload) {
  try {
    const admin = await authService.bootstrapAdmin(payload);
    return {
      statusCode: 201,
      body: {
        message: 'Hospital Administrator provisioned successfully.',
        user: admin,
      },
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 403,
      body: { error: err.statusCode ? err.message : 'Unable to complete request.' },
    };
  }
}

async function requestPasswordReset(payload, deliver) {
  try {
    const result = await authService.requestPasswordReset(payload.email, deliver);
    return {
      statusCode: 200,
      body: result,
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 400,
      body: { error: err.statusCode ? err.message : 'Unable to complete request.' },
    };
  }
}

async function resetPassword(payload) {
  try {
    const result = await authService.resetPassword(payload);
    return {
      statusCode: 200,
      body: result,
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 400,
      body: { error: err.statusCode ? err.message : 'Unable to complete request.' },
    };
  }
}

async function changePassword(payload, req) {
  const authResult = requireAuth(req);
  if (!authResult.authenticated) {
    return authResult;
  }
  try {
    const result = await authService.changePassword({
      userId: authResult.user.id,
      currentPassword: payload.currentPassword,
      newPassword: payload.newPassword,
    });
    return {
      statusCode: 200,
      body: result,
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 400,
      body: { error: err.statusCode ? err.message : 'Unable to complete request.' },
    };
  }
}

module.exports = {
  register,
  login,
  getCurrentUser,
  logout,
  bootstrapAdmin,
  requestPasswordReset,
  resetPassword,
  changePassword,
  createSessionCookieHeader,
  createExpiredCookieHeader,
};
