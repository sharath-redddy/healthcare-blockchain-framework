CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  wallet_address TEXT,
  email TEXT, password_hash TEXT, email_verified INTEGER NOT NULL DEFAULT 0,
  account_status TEXT NOT NULL DEFAULT 'ACTIVE', failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT, last_login_at TEXT, updated_at TEXT, doctor_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_wallet ON users(wallet_address);

CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  patient_address TEXT,
  original_filename TEXT,
  mime_type TEXT,
  size_bytes INTEGER,
  cid TEXT NOT NULL,
  ipfs_mode TEXT NOT NULL,
  wrapped_file_key TEXT NOT NULL,
  tx_hash TEXT,
  on_chain_record_id TEXT,
  uploaded_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_records_patient_id ON records(patient_id);
CREATE INDEX IF NOT EXISTS idx_records_cid ON records(cid);

CREATE TABLE IF NOT EXISTS access_permissions (
  id TEXT PRIMARY KEY,
  patient_address TEXT NOT NULL,
  provider_address TEXT NOT NULL,
  doctor_address TEXT,
  is_granted INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  tx_hash TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(patient_address, provider_address)
);
CREATE INDEX IF NOT EXISTS idx_permissions_pair ON access_permissions(patient_address, provider_address);

CREATE TABLE IF NOT EXISTS public_keys (
  user_id TEXT PRIMARY KEY,
  public_key_pem TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dev_private_keys (
  user_id TEXT PRIMARY KEY,
  encrypted_private_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  patient_id TEXT,
  record_id TEXT,
  result TEXT,
  tx_hash TEXT,
  details TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_patient ON audit_events(patient_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unique_email
  ON users(lower(email))
  WHERE email IS NOT NULL AND email != '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_doctor_id
  ON users(upper(doctor_id))
  WHERE doctor_id IS NOT NULL AND doctor_id != '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unique_wallet
  ON users(lower(wallet_address))
  WHERE wallet_address IS NOT NULL AND wallet_address != '';
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_activity_at TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_reset_user ON password_reset_tokens(user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_reset_token_hash ON password_reset_tokens(token_hash);
CREATE TABLE IF NOT EXISTS storage_uploads (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, cid TEXT,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS uploads_by_cid ON storage_uploads(cid);
CREATE TABLE IF NOT EXISTS chain_operations (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  patient TEXT NOT NULL, target TEXT NOT NULL,
  method TEXT NOT NULL, chain_id INTEGER NOT NULL, contract TEXT NOT NULL,
  start_block INTEGER NOT NULL, anchor TEXT NOT NULL, nonce INTEGER,
  status TEXT NOT NULL DEFAULT 'prepared', tx_hash TEXT UNIQUE,
  block_number INTEGER, block_hash TEXT, record_id TEXT,
  payload TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_consent ON chain_operations(patient_id, provider_id)
  WHERE status IN ('prepared','pending');
CREATE INDEX IF NOT EXISTS chain_by_patient ON chain_operations(patient_id, status);
