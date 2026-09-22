// Module 13 & Administrative Governance Portal
// Strict Session-Bound Architecture:
// - All administrative actions strictly bound to authenticated admin session (currentUser)
// - NO admin switcher, selector, or public registration form
// - User lifecycle management (List, Provision Patients/Doctors/Admins with Wallets, Delete/Revoke)
// - Patient-to-Doctor access permissions monitoring
// - Comprehensive system audit logs inspection

import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchUsers,
  fetchAuditLogs,
  adminRegisterUser,
  adminDeleteUser,
  adminFetchAccessGrants,
  adminLinkWallet,
} from '../api/backend';
import { ROLES } from '../constants/roles';
import AuditView from './AuditView';
import WalletConnect from './WalletConnect';

function AdminDashboard({ currentUser, activeSubTab, onSelectSubTab }) {
  const adminId = currentUser?.id;
  const [adminWallet, setAdminWallet] = useState(currentUser?.walletAddress || null);

  // User management form state
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState(ROLES.DOCTOR);
  const [newUserWallet, setNewUserWallet] = useState('');

  // Admin wallet connection state
  const [connectedWallet, setConnectedWallet] = useState(null);
  const [adminWalletInput, setAdminWalletInput] = useState('');

  const [allUsers, setAllUsers] = useState([]);
  const [accessGrants, setAccessGrants] = useState([]);
  const [systemAuditEvents, setSystemAuditEvents] = useState([]);
  const [internalTab, setInternalTab] = useState('overview'); // 'overview' | 'users' | 'grants' | 'audit'
  const activeTab = activeSubTab || internalTab;
  const setActiveTab = onSelectSubTab || setInternalTab;
  const [statusMessage, setStatusMessage] = useState(null);
  const [statusType, setStatusType] = useState('info');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (currentUser?.walletAddress) {
      setAdminWallet(currentUser.walletAddress);
    }
  }, [currentUser]);

  const loadUsersList = useCallback(async () => {
    try {
      const data = await fetchUsers();
      setAllUsers(data.users || []);
    } catch (err) {
      setStatusType('error');
      setStatusMessage(`Error fetching users: ${err.message}`);
    }
  }, []);

  const loadAuditEvents = useCallback(async () => {
    if (!adminId) return;
    try {
      const logs = await fetchAuditLogs({ adminId });
      setSystemAuditEvents(logs || []);
    } catch (err) {
      setStatusType('error');
      setStatusMessage(`Failed to fetch admin audit logs: ${err.message}`);
    }
  }, [adminId]);

  const loadAccessGrants = useCallback(async () => {
    if (!adminId) return;
    try {
      const grants = await adminFetchAccessGrants({ adminId });
      setAccessGrants(grants || []);
    } catch {
      setAccessGrants([]);
    }
  }, [adminId]);

  useEffect(() => {
    loadUsersList();
    loadAuditEvents();
    loadAccessGrants();
  }, [loadUsersList, loadAuditEvents, loadAccessGrants]);

  async function handleCreateUser(e) {
    e.preventDefault();
    if (!newUserName.trim()) return;
    if (!adminId) {
      setStatusType('error');
      setStatusMessage('Admin session missing. Please log in.');
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const user = await adminRegisterUser({
        name: newUserName.trim(),
        role: newUserRole,
        walletAddress: newUserWallet.trim() || undefined,
      });
      setNewUserName('');
      setNewUserWallet('');
      await loadUsersList();
      await loadAuditEvents();
      setStatusType('success');
      setStatusMessage(`Successfully provisioned ${user.role} "${user.name}" (ID: ${user.id.slice(0, 8)}...).`);
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUser(user) {
    if (!adminId) return;
    if (user.id === adminId) {
      setStatusType('error');
      setStatusMessage('Administrators cannot delete their own account.');
      return;
    }
    const confirmed = window.confirm(
      `Permanently delete user "${user.name}" (${user.role})?\n\nThis will revoke all active permissions and remove associated records.`
    );
    if (!confirmed) return;

    setBusy(true);
    setStatusMessage(null);
    try {
      await adminDeleteUser({ userId: user.id });
      await loadUsersList();
      await loadAccessGrants();
      await loadAuditEvents();
      setStatusType('success');
      setStatusMessage(`User "${user.name}" permanently deleted.`);
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLinkAdminWallet(targetAddress) {
    const addressToLink = (targetAddress || adminWalletInput).trim();
    if (!adminId) return;
    if (!addressToLink) {
      setStatusType('error');
      setStatusMessage('Please enter or connect a valid Ethereum address.');
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      await adminLinkWallet({ adminId, walletAddress: addressToLink });
      setAdminWallet(addressToLink);
      setStatusType('success');
      setStatusMessage(`Linked administrator wallet: ${addressToLink}`);
      setAdminWalletInput('');
      await loadUsersList();
      await loadAuditEvents();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  const patientCount = allUsers.filter((u) => u.role === ROLES.PATIENT).length;
  const doctorCount = allUsers.filter((u) => u.role === ROLES.DOCTOR).length;
  const adminCount = allUsers.filter((u) => u.role === ROLES.HOSPITAL_ADMIN).length;
  const activeGrantCount = accessGrants.filter((g) => g.isGranted || g.status === 'ACTIVE').length;

  return (
    <div className="portal-container">
      <div className="portal-header">
        <div>
          <h2>Welcome, {currentUser?.name || 'Administrator'}</h2>
          <p className="portal-subtitle">
            Enterprise Governance: User provisioning, role assignment, blockchain access oversight, and immutable audit logs.
          </p>
        </div>
      </div>

      {statusMessage && (
        <div className={`portal-alert alert-${statusType}`}>
          {statusType === 'error' ? '⚠️ ' : statusType === 'success' ? '✅ ' : 'ℹ️ '}
          {statusMessage}
        </div>
      )}

      {/* Admin Identity & Blockchain Wallet Card */}
      <div className="portal-card" style={{ marginBottom: '1.5rem' }}>
        <div className="portal-card-header">
          <h3>🏛️ Hospital Administrator Identity &amp; Governance Wallet</h3>
        </div>
        <div className="profile-grid">
          <div className="identity-info-box">
            <p style={{ margin: '0 0 0.5rem' }}>
              <strong style={{ color: 'var(--text-muted)' }}>Administrator Name:</strong>{' '}
              <span style={{ fontWeight: 600 }}>{currentUser?.name}</span>
            </p>
            <p style={{ margin: '0 0 0.5rem' }}>
              <strong style={{ color: 'var(--text-muted)' }}>Admin Email:</strong>{' '}
              <span>{currentUser?.email || 'N/A'}</span>
            </p>
            <p style={{ margin: '0' }}>
              <strong style={{ color: 'var(--text-muted)' }}>Role:</strong>{' '}
              <span className="role-tag role-admin" style={{ display: 'inline-block' }}>HOSPITAL_ADMIN (GOVERNANCE)</span>
            </p>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                  BLOCKCHAIN GOVERNANCE WALLET:
                </span>
                <div style={{ marginTop: '0.25rem' }}>
                  {adminWallet ? (
                    <span className="mono-badge" style={{ fontSize: '0.85rem', color: '#059669', background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
                      🔗 Linked: {adminWallet}
                    </span>
                  ) : (
                    <span className="warning-badge" style={{ fontSize: '0.85rem' }}>
                      ⚠️ No wallet linked (Connect MetaMask to authorize on-chain actions)
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                <WalletConnect
                  compact
                  connectedWallet={connectedWallet}
                  onConnected={(addr) => {
                    setConnectedWallet(addr);
                    handleLinkAdminWallet(addr);
                  }}
                  onDisconnected={() => setConnectedWallet(null)}
                />

                {connectedWallet && adminWallet?.toLowerCase() !== connectedWallet.toLowerCase() && (
                  <button
                    className="portal-btn-accent"
                    onClick={() => handleLinkAdminWallet(connectedWallet)}
                    disabled={busy}
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}
                  >
                    🦊 Link Connected Wallet
                  </button>
                )}
              </div>
            </div>

            {!adminWallet && (
              <div className="inline-form" style={{ marginTop: '0.75rem' }}>
                <input
                  type="text"
                  placeholder="0x... enter admin wallet address"
                  value={adminWalletInput}
                  onChange={(e) => setAdminWalletInput(e.target.value)}
                  className="portal-input"
                  style={{ fontSize: '0.85rem' }}
                />
                <button
                  type="button"
                  onClick={() => handleLinkAdminWallet()}
                  disabled={busy}
                  className="portal-btn-primary"
                  style={{ fontSize: '0.85rem' }}
                >
                  Link
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Subtab Navigation */}
      <div className="subtab-bar">
        <button
          className={`subtab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          📊 System Overview
        </button>
        <button
          className={`subtab-btn ${activeTab === 'users' ? 'active' : ''}`}
          onClick={() => setActiveTab('users')}
        >
          👥 User Management &amp; Provisioning ({allUsers.length})
        </button>
        <button
          className={`subtab-btn ${activeTab === 'grants' ? 'active' : ''}`}
          onClick={() => setActiveTab('grants')}
        >
          🔗 Access Permissions Oversight ({accessGrants.length})
        </button>
        <button
          className={`subtab-btn ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
        >
          📋 System Audit Trail ({systemAuditEvents.length})
        </button>
      </div>

      {/* Subtab 1: System Overview */}
      {activeTab === 'overview' && (
        <div>
          <div className="admin-stats-grid">
            <div className="admin-stat-card">
              <span className="stat-card-icon">👤</span>
              <div className="stat-card-content">
                <span className="stat-card-value">{patientCount}</span>
                <span className="stat-card-label">Registered Patients</span>
              </div>
            </div>
            <div className="admin-stat-card">
              <span className="stat-card-icon">🩺</span>
              <div className="stat-card-content">
                <span className="stat-card-value">{doctorCount}</span>
                <span className="stat-card-label">Licensed Clinicians</span>
              </div>
            </div>
            <div className="admin-stat-card">
              <span className="stat-card-icon">🏥</span>
              <div className="stat-card-content">
                <span className="stat-card-value">{adminCount}</span>
                <span className="stat-card-label">Hospital Administrators</span>
              </div>
            </div>
            <div className="admin-stat-card">
              <span className="stat-card-icon">🔐</span>
              <div className="stat-card-content">
                <span className="stat-card-value">{activeGrantCount}</span>
                <span className="stat-card-label">Active Doctor Grants</span>
              </div>
            </div>
          </div>

          <div className="portal-card" style={{ marginTop: '1.5rem' }}>
            <div className="portal-card-header">
              <h3>System Architecture &amp; Security Compliance</h3>
              <p className="portal-card-sub">
                Enterprise Layer-2 blockchain healthcare infrastructure security configuration.
              </p>
            </div>
            <div className="table-responsive">
              <table className="portal-table">
                <tbody>
                  <tr>
                    <td><strong>Encryption Primitives:</strong></td>
                    <td>AES-256-GCM symmetric payload encryption + RSA-OAEP 2048-bit key wrapping</td>
                  </tr>
                  <tr>
                    <td><strong>Decentralized Storage:</strong></td>
                    <td>IPFS Content Addressed Storage with encrypted medical records</td>
                  </tr>
                  <tr>
                    <td><strong>Blockchain Ledger:</strong></td>
                    <td>Ethereum Layer-2 Smart Contract (<code>HealthcareRecords.sol</code>)</td>
                  </tr>
                  <tr>
                    <td><strong>Identity &amp; Authentication:</strong></td>
                    <td>Argon2id password hashing + SQLite server-side hashed sessions (HttpOnly cookies)</td>
                  </tr>
                  <tr>
                    <td><strong>Authorization Model:</strong></td>
                    <td>Patient-controlled explicit authorization with Unique Doctor IDs (<code>DOC-XXXXXX</code>)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Subtab 2: User Lifecycle Management & Provisioning */}
      {activeTab === 'users' && (
        <div>
          {/* User Provisioning Card */}
          <div className="portal-card" style={{ marginBottom: '1.5rem' }}>
            <div className="portal-card-header">
              <h3>Provision New System User</h3>
              <p className="portal-card-sub">
                Create new Patient, Doctor, or Administrator accounts with optional linked Ethereum wallets.
              </p>
            </div>
            <form onSubmit={handleCreateUser} className="admin-create-user-form">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'end' }}>
                <div>
                  <label className="field-label">Full Name:</label>
                  <input
                    type="text"
                    placeholder="e.g. Dr. Jane Smith"
                    value={newUserName}
                    onChange={(e) => setNewUserName(e.target.value)}
                    className="portal-input"
                    required
                  />
                </div>

                <div>
                  <label className="field-label">System Role:</label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value)}
                    className="portal-select"
                  >
                    <option value={ROLES.PATIENT}>👤 Patient (Record Owner)</option>
                    <option value={ROLES.DOCTOR}>🩺 Doctor / Healthcare Provider</option>
                    <option value={ROLES.HOSPITAL_ADMIN}>🏥 Hospital Administrator</option>
                  </select>
                </div>

                <div>
                  <label className="field-label">Wallet Address (Optional):</label>
                  <input
                    type="text"
                    placeholder="0x... (40 hex chars)"
                    value={newUserWallet}
                    onChange={(e) => setNewUserWallet(e.target.value)}
                    className="portal-input font-mono"
                  />
                </div>

                <div>
                  <button type="submit" disabled={busy} className="portal-btn-primary" style={{ width: '100%' }}>
                    {busy ? 'Provisioning...' : 'Provision User'}
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* User Directory Table */}
          <div className="portal-card">
            <div className="portal-card-header">
              <h3>System User Directory</h3>
              <p className="portal-card-sub">
                All registered patients, clinicians, and administrators in the system.
              </p>
            </div>
            <div className="table-responsive">
              <table className="portal-table">
                <thead>
                  <tr>
                    <th>User ID</th>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Doctor ID</th>
                    <th>Linked Wallet</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allUsers.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <span className="mono-badge">{u.id.slice(0, 8)}...</span>
                      </td>
                      <td>
                        <strong>{u.name}</strong>
                      </td>
                      <td>
                        <span className={`role-tag role-${u.role.toLowerCase().replace('_', '-')}`}>
                          {u.role}
                        </span>
                      </td>
                      <td>
                        {u.doctorId ? (
                          <span className="doctor-id-code font-mono" style={{ fontSize: '0.8rem', padding: '0.2rem 0.4rem' }}>
                            {u.doctorId}
                          </span>
                        ) : (
                          <span className="tx-none">—</span>
                        )}
                      </td>
                      <td>
                        {u.walletAddress ? (
                          <span className="mono-badge" title={u.walletAddress}>
                            {u.walletAddress.slice(0, 8)}...{u.walletAddress.slice(-6)}
                          </span>
                        ) : (
                          <span className="warning-badge" style={{ fontSize: '0.75rem' }}>No wallet</span>
                        )}
                      </td>
                      <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                      <td>
                        {u.id !== adminId && (
                          <button
                            className="portal-btn-danger"
                            style={{ fontSize: '0.8rem', padding: '0.3rem 0.6rem' }}
                            onClick={() => handleDeleteUser(u)}
                            disabled={busy}
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Subtab 3: Access Permissions Oversight */}
      {activeTab === 'grants' && (
        <div className="portal-card">
          <div className="portal-card-header">
            <h3>Global Patient-to-Doctor Access Permissions</h3>
            <p className="portal-card-sub">
              Auditable records of all patient authorizations and revocations on-chain and in SQLite.
            </p>
          </div>

          {accessGrants.length === 0 ? (
            <div className="empty-notice">
              <p>No access grants have been recorded yet.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="portal-table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Doctor</th>
                    <th>Status</th>
                    <th>Blockchain Tx</th>
                    <th>Updated At</th>
                  </tr>
                </thead>
                <tbody>
                  {accessGrants.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <strong>{g.patientName}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {g.patientAddress ? `${g.patientAddress.slice(0, 8)}...` : 'No wallet'}
                        </div>
                      </td>
                      <td>
                        <strong>{g.doctorName}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {g.doctorAddress ? `${g.doctorAddress.slice(0, 8)}...` : 'No wallet'}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${g.status === 'ACTIVE' || g.isGranted ? 'badge-success' : 'badge-danger'}`}>
                          {g.status || (g.isGranted ? 'ACTIVE' : 'REVOKED')}
                        </span>
                      </td>
                      <td>
                        {g.txHash ? (
                          <span className="tx-hash-badge" title={g.txHash}>
                            {g.txHash.slice(0, 10)}...
                          </span>
                        ) : (
                          <span className="tx-none">—</span>
                        )}
                      </td>
                      <td>{new Date(g.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Subtab 4: Audit Logs */}
      {activeTab === 'audit' && (
        <AuditView
          events={systemAuditEvents}
          title="Hospital-Wide System Audit Trail"
          emptyMessage="No administrative audit events recorded yet."
        />
      )}
    </div>
  );
}

export default AdminDashboard;
