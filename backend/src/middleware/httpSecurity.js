const { ROLES } = require('../constants/roles');
const { authenticateRequest } = require('./authMiddleware');

const publicPaths = new Set([
  'GET /api/roles', 'POST /api/auth/register', 'POST /api/auth/login',
  'POST /api/auth/logout', 'POST /api/auth/bootstrap-admin',
  'POST /api/auth/reset-password-request', 'POST /api/auth/reset-password',
]);
const patientPaths = new Set([
  '/api/records', '/api/records/upload', '/api/access/grant', '/api/access/revoke',
  '/api/access/grant-by-doctor-id', '/api/access/revoke-by-doctor-id',
]);
const reject = (statusCode, error) => ({ statusCode, body: { error } });

function authorize(req, path) {
  if (publicPaths.has(req.method + ' ' + path)) return;
  const user = authenticateRequest(req);
  if (!user) return reject(401, path.startsWith('/api/admin/')
    ? 'Access forbidden: Hospital Administrator role required.' : 'Authentication required.');
  if (path === '/api/users' || path.startsWith('/api/admin/')) {
    if (user.role !== ROLES.HOSPITAL_ADMIN) return reject(403, 'Access forbidden: Hospital Administrator role required.');
  }
  if (patientPaths.has(path) && user.role !== ROLES.PATIENT) {
    return reject(403, 'Access forbidden: caller is not a PATIENT.');
  }
  const owner = path.match(/^\/api\/users\/([^/]+)\/(wallet|keys)$/);
  if (owner && owner[1] !== user.id) {
    return reject(403, 'IDOR violation: only the account owner can change this resource.');
  }
  const pair = path.match(/^\/api\/access\/([^/]+)\/([^/]+)$/);
  if (pair && pair[user.role === ROLES.PATIENT ? 1 : 2] !== user.id) {
    return reject(403, 'Access forbidden: unrelated account.');
  }
}

function createGuard() {
  const allowed = new Set((process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean));
  if (process.env.NODE_ENV !== 'production') {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      for (const port of [5173, 4173, Number(process.env.PORT || 4000)]) allowed.add('http://' + host + ':' + port);
    }
  }
  const buckets = new Map();
  return (req, res, path) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    if (origin) {
      if (origin === 'null' || !allowed.has(origin)) return reject(403, 'Origin denied.');
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    } else if (req.headers['sec-fetch-site'] === 'cross-site') {
      return reject(403, 'Cross-site request denied.');
    }
    if (req.method === 'OPTIONS' || (path === '/api/auth/logout' && req.method === 'POST')) return;
    const group = path.startsWith('/api/auth/') && req.method === 'POST' ? 'auth'
      : path.endsWith('/keys') || path.endsWith('/upload') ? 'heavy' : 'api';
    const key = group + ':' + req.socket.remoteAddress;
    const now = Date.now();
    if (buckets.size >= 4096) {
      for (const [id, bucket] of buckets) if (bucket.until <= now) buckets.delete(id);
      if (!buckets.has(key) && buckets.size >= 4096) return reject(429, 'Too many requests.');
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.until <= now) {
      bucket = { until: now + 60000, count: 0 };
      buckets.set(key, bucket);
    }
    if (++bucket.count > {auth: 40, heavy: 12, api: 240}[group]) {
      res.setHeader('Retry-After', Math.ceil((bucket.until - now) / 1000));
      return reject(429, 'Too many requests.');
    }
    return authorize(req, path);
  };
}

module.exports = { createGuard };
