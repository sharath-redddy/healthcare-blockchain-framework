const { Worker, MessageChannel, receiveMessageOnPort } = require('node:worker_threads');

// Parse only the settings we support. Never pass a connectionString that
// could override certificate validation or load files from URL parameters.
function connectionConfig(value) {
  try {
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    const mode = url.searchParams.get('sslmode');
    const plaintext = local && mode === 'disable' && process.env.NODE_ENV !== 'production' && process.env.RENDER !== 'true';
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username ||
        !url.password || !/^\/[a-zA-Z0-9_.-]+$/.test(url.pathname) ||
        (!plaintext && mode && !['require', 'verify-full'].includes(mode))) throw new Error();
    return {
      host: url.hostname, port: Number(url.port || 5432), database: url.pathname.slice(1),
      user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      ssl: plaintext ? false : { rejectUnauthorized: true },
      enableChannelBinding: true, connectionTimeoutMillis: 10000, idleTimeoutMillis: 20000,
      query_timeout: 15000, keepAlive: true, max: 1,
    };
  } catch { throw new Error('Invalid or insecure PostgreSQL configuration.'); }
}

// Preserve the synchronous service API used by SQLite and its callers. The
// worker owns the pg socket. One outstanding request per process also prevents
// unrelated callers from joining an open transaction.
function openPostgres(value) {
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(require.resolve('./pgWorker'), {
    workerData: { config: connectionConfig(value), port: port2 }, transferList: [port2],
  });
  worker.unref();
  port1.unref();
  let closed = false;
  function call(sql, params, exec = false) {
    if (closed) throw new Error('Database connection closed.');
    const signal = new Int32Array(new SharedArrayBuffer(4));
    port1.postMessage({ sql, params, signal, exec });
    if (Atomics.wait(signal, 0, 0, 30000) === 'timed-out') {
      closed = true;
      worker.terminate();
      throw new Error('Database worker timed out. Restart before retrying.');
    }
    const result = receiveMessageOnPort(port1)?.message;
    if (!result || result.error) {
      throw Object.assign(new Error('PostgreSQL operation failed.'), { code: result?.error });
    }
    return result;
  }
  return {
    dialect: 'postgres',
    exec(sql) { call(sql, [], true); },
    prepare(sql) {
      let i = 0;
      // Translate literal SQLite UTC offsets and positional bind markers.
      const statement = sql.replace(/datetime\('now',\s*'([+-]?\d+ (?:hours?|days?))'\)/g,
        "to_char((CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + interval '$1', 'YYYY-MM-DD HH24:MI:SS')")
        .replace(/'(?:(?:'')|[^'])*'|\?/g, token => token === '?' ? '$' + (++i) : token);
      const rows = (...args) => call(statement, args).rows;
      return {
        get: (...args) => rows(...args)[0], all: rows, iterate: rows,
        run: (...args) => ({ changes: call(statement, args).changes }),
      };
    },
    close() {
      if (!closed) {
        try { call(null, []); }
        finally { closed = true; port1.close(); worker.terminate(); }
      }
    },
  };
}

module.exports = { openPostgres, connectionConfig };
