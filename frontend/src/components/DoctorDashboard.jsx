import TransactionHash from './TransactionHash';
// Module 11 & 12: Doctor / Healthcare Provider Dashboard
// Strict Session-Bound Architecture:
// - All operations strictly bound to authenticated doctor session (currentUser)
// - NO doctor switcher, selector, or identity switching
// - Doctor ID (DOC-XXXXXX) prominently displayed with [ Copy ID ]
// - Authorized Patients tab displays ONLY patients who explicitly granted access to this doctor
// - Decrypted download and retrieval of authorized patient records
// - RSA-OAEP 2048-bit keypair management for confidential envelope encryption

import React, { useState, useEffect, useCallback } from 'react';
import {
  linkWallet,
  generateKeysForUser,
  fetchUserPublicKey,
  fetchAccessibleRecords,
  downloadDecryptedRecord,
  fetchAuditLogs,
  fetchAuthorizedPatientsForDoctor,
} from '../api/backend';
import AuditView from './AuditView';

function DoctorDashboard({ connectedWallet, currentUser, activeSubTab, onSelectSubTab }) {
  const docId = currentUser?.id;
  const doctorIdToDisplay = currentUser?.doctorId || 'DOC-PENDING';

  const [doctorWallet, setDoctorWallet] = useState(currentUser?.walletAddress || null);
  const [walletInput, setWalletInput] = useState('');
  const [publicKey, setPublicKey] = useState(null);
  const [accessibleRecords, setAccessibleRecords] = useState([]);
  const [authorizedPatients, setAuthorizedPatients] = useState([]);
  const [auditEvents, setAuditEvents] = useState([]);
  const [statusMessage, setStatusMessage] = useState(null);
  const [statusType, setStatusType] = useState('info');
  const [busy, setBusy] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  // Sub-tabs: 'authorized-patients' | 'records' | 'keys' | 'audit'
  const [internalTab, setInternalTab] = useState('authorized-patients');
  const currentTab = activeSubTab || internalTab;
  const setCurrentTab = onSelectSubTab || setInternalTab;

  useEffect(() => {
    if (currentUser?.walletAddress) {
      setDoctorWallet(currentUser.walletAddress);
    }
  }, [currentUser]);

  const loadDoctorData = useCallback(async () => {
    if (!docId) {
      setAccessibleRecords([]);
      setAuthorizedPatients([]);
      setPublicKey(null);
      setAuditEvents([]);
      return;
    }

    try {
      // 1. Fetch public key for this authenticated doctor
      try {
        const keyData = await fetchUserPublicKey(docId);
        setPublicKey(keyData.publicKey);
      } catch {
        setPublicKey(null);
      }

      // 2. Fetch accessible clinical records for this authenticated doctor
      try {
        const recordsData = await fetchAccessibleRecords({ providerId: docId });
        setAccessibleRecords(recordsData.records || []);
      } catch {
        setAccessibleRecords([]);
      }

      // 3. Fetch patients who have explicitly authorized this doctor
      try {
        const patients = await fetchAuthorizedPatientsForDoctor();
        setAuthorizedPatients(patients || []);
      } catch {
        setAuthorizedPatients([]);
      }

      // 4. Fetch audit logs strictly for this authenticated doctor
      try {
        const logs = await fetchAuditLogs({ providerId: docId });
        setAuditEvents(logs || []);
      } catch {
        setAuditEvents([]);
      }
    } catch (err) {
      console.error('Error loading doctor dashboard data:', err);
    }
  }, [docId]);

  useEffect(() => {
    loadDoctorData();
  }, [loadDoctorData]);

  async function handleLinkWallet(address) {
    const targetAddr = (address || walletInput).trim();
    if (!targetAddr || !docId) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      await linkWallet({ userId: docId, walletAddress: targetAddr });
      setDoctorWallet(targetAddr);
      setStatusType('success');
      setStatusMessage(`Linked wallet ${targetAddr} to doctor profile.`);
      setWalletInput('');
      await loadDoctorData();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateKeys() {
    if (!docId) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const keyData = await generateKeysForUser(docId);
      setPublicKey(keyData.publicKey);
      setStatusType('success');
      setStatusMessage('RSA-OAEP 2048-bit key pair generated successfully.');
      await loadDoctorData();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDecryptAndDownload(record) {
    if (!docId) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const result = await downloadDecryptedRecord({
        recordId: record.id,
        requesterId: docId,
        defaultFilename: record.originalFilename,
      });
      setStatusType('success');
      setStatusMessage(`Successfully decrypted and downloaded ${result.filename} (${result.sizeBytes} bytes).`);
      await loadDoctorData();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(`Decryption failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal-container">
      {/* Doctor Header Banner */}
      <div className="doctor-id-banner">
        <div className="doctor-id-badge-col">
          <span className="doctor-badge-icon">🩺</span>
          <div>
            <h2 className="doctor-welcome-title">Welcome, Dr. {currentUser?.name || 'Doctor'}</h2>
            <div className="doctor-id-display-row">
              <span className="doctor-id-label">YOUR DOCTOR ID:</span>
              <span className="doctor-id-code font-mono">{doctorIdToDisplay}</span>
              <button
                type="button"
                className="btn btn-sm btn-secondary copy-btn"
                onClick={() => {
                  navigator.clipboard.writeText(doctorIdToDisplay);
                  setCopySuccess(true);
                  setTimeout(() => setCopySuccess(false), 2500);
                }}
              >
                {copySuccess ? '✓ Copied!' : '📋 Copy ID'}
              </button>
            </div>
            <p className="doctor-id-explainer">
              Share this ID with patients who want to grant you access to their medical records.
            </p>
          </div>
        </div>

        <div className="doctor-id-stats">
          <div className="stat-pill">
            <span className="stat-num">{authorizedPatients.length}</span>
            <span className="stat-lbl">Authorized Patients</span>
          </div>
          <div className="stat-pill">
            <span className="stat-num">{accessibleRecords.length}</span>
            <span className="stat-lbl">Accessible Records</span>
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className={`portal-alert alert-${statusType}`}>
          {statusType === 'error' ? '⚠️ ' : statusType === 'success' ? '✅ ' : 'ℹ️ '}
          {statusMessage}
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div className="subtab-bar">
        <button
          className={`subtab-btn ${currentTab === 'authorized-patients' ? 'active' : ''}`}
          onClick={() => setCurrentTab('authorized-patients')}
        >
          👥 Authorized Patients ({authorizedPatients.length})
        </button>
        <button
          className={`subtab-btn ${currentTab === 'records' ? 'active' : ''}`}
          onClick={() => setCurrentTab('records')}
        >
          📂 Authorized Records ({accessibleRecords.length})
        </button>
        <button
          className={`subtab-btn ${currentTab === 'keys' ? 'active' : ''}`}
          onClick={() => setCurrentTab('keys')}
        >
          🔑 Keys &amp; Identity
        </button>
        <button
          className={`subtab-btn ${currentTab === 'audit' ? 'active' : ''}`}
          onClick={() => setCurrentTab('audit')}
        >
          📋 Access Audit Trail ({auditEvents.length})
        </button>
        <button
          className="subtab-btn refresh-btn"
          onClick={loadDoctorData}
          disabled={busy}
        >
          🔄 Refresh
        </button>
      </div>

      {/* Tab 1: Authorized Patients */}
      {currentTab === 'authorized-patients' && (
        <div className="portal-card">
          <div className="portal-card-header">
            <h3>👥 Patients Who Have Granted You Access</h3>
            <p className="portal-card-sub">
              These patients have explicitly authorized your Doctor ID ({doctorIdToDisplay}). You can view and decrypt only their authorized records.
            </p>
          </div>

          {authorizedPatients.length === 0 ? (
            <div className="empty-notice">
              <span className="empty-icon">🛡️</span>
              <p>No patients have authorized your Doctor ID yet.</p>
              <small>Patients can add you in their portal using your ID: <strong>{doctorIdToDisplay}</strong></small>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="portal-table">
                <thead>
                  <tr>
                    <th>Patient Name</th>
                    <th>Wallet Address</th>
                    <th>Accessible Records</th>
                    <th>Access Granted At</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {authorizedPatients.map((pt) => (
                    <tr key={pt.patientId || pt.patientAddress}>
                      <td>
                        <strong>{pt.patientName || 'Patient'}</strong>
                      </td>
                      <td>
                        {pt.patientAddress ? (
                          <span className="mono-badge" title={pt.patientAddress}>
                            {pt.patientAddress.slice(0, 10)}...{pt.patientAddress.slice(-6)}
                          </span>
                        ) : (
                          <span className="tx-none">No wallet</span>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-info">{pt.recordCount || 0} record(s)</span>
                      </td>
                      <td>
                        {pt.grantedAt ? new Date(pt.grantedAt).toLocaleDateString() : 'Active'}
                      </td>
                      <td>
                        <button
                          className="portal-btn-secondary"
                          onClick={() => setCurrentTab('records')}
                        >
                          View Records →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Accessible Records */}
      {currentTab === 'records' && (
        <div className="portal-card">
          <div className="portal-card-header">
            <h3>📂 Records Available for Clinical Retrieval</h3>
            <p className="portal-card-sub">
              Only records from patients who have actively granted permission to Dr. {currentUser?.name} ({doctorIdToDisplay}) are listed.
            </p>
          </div>

          {accessibleRecords.length === 0 ? (
            <div className="empty-notice">
              <span className="empty-icon">🔒</span>
              <p>No accessible records available.</p>
              <span className="empty-sub">
                Once an authorized patient uploads a record or grants access to your Doctor ID, it will appear here.
              </span>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="portal-table">
                <thead>
                  <tr>
                    <th>Patient Name</th>
                    <th>Document</th>
                    <th>MIME Type</th>
                    <th>Size</th>
                    <th>IPFS Storage (CID)</th>
                    <th>Blockchain Tx</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {accessibleRecords.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.patientName || 'Patient'}</strong>
                      </td>
                      <td>{r.originalFilename}</td>
                      <td>
                        <span className="mime-badge">{r.mimeType}</span>
                      </td>
                      <td>{(r.sizeBytes / 1024).toFixed(1)} KB</td>
                      <td>
                        <code className="mono-badge" title={r.cid}>
                          {r.cid.slice(0, 14)}... {r.ipfsMode === 'mock' ? '(Mock)' : r.ipfsMode}
                        </code>
                      </td>
                      <td>
                        {r.txHash ? (
                          <span className="tx-hash-badge" title={r.txHash}>
                            <TransactionHash item={r}>{r.txHash.slice(0, 8)}...</TransactionHash>
                          </span>
                        ) : (
                          <span className="tx-none">—</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="portal-btn-primary action-decrypt-btn"
                          onClick={() => handleDecryptAndDownload(r)}
                          disabled={busy}
                        >
                          🔓 Decrypt &amp; Download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Keys & Wallet Management */}
      {currentTab === 'keys' && (
        <div className="portal-card">
          <div className="portal-card-header">
            <h3>🔑 Provider Identity &amp; Cryptographic Keys</h3>
            <p className="portal-card-sub">
              Manage your Ethereum Layer-2 wallet address and RSA-OAEP 2048-bit keypair used for confidential envelope encryption.
            </p>
          </div>

          <div className="profile-grid">
            <div className="identity-info-box">
              <h4 style={{ margin: '0 0 0.75rem', color: 'var(--text-heading)' }}>Doctor Profile Information</h4>
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Name:</strong> Dr. {currentUser?.name}
              </p>
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Email:</strong> {currentUser?.email || 'N/A'}
              </p>
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Doctor ID:</strong>{' '}
                <span className="doctor-id-code font-mono" style={{ padding: '0.2rem 0.5rem', fontSize: '0.9rem' }}>
                  {doctorIdToDisplay}
                </span>
              </p>
              <p style={{ margin: '0' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Role:</strong>{' '}
                <span className="role-tag role-doctor">LICENSED CLINICIAN / DOCTOR</span>
              </p>
            </div>

            <div className="key-management-box">
              <h4>Blockchain Wallet Address</h4>
              <p className="box-note">
                <strong>Linked Wallet:</strong>{' '}
                {doctorWallet ? (
                  <span className="mono-badge">{doctorWallet}</span>
                ) : (
                  <span className="warning-badge">No wallet linked</span>
                )}
              </p>

              {connectedWallet && doctorWallet !== connectedWallet && (
                <button
                  className="portal-btn-accent"
                  onClick={() => handleLinkWallet(connectedWallet)}
                  disabled={busy}
                  style={{ marginBottom: '0.75rem' }}
                >
                  🦊 Link Connected MetaMask ({connectedWallet.slice(0, 6)}...{connectedWallet.slice(-4)})
                </button>
              )}

              {!doctorWallet && (
                <div className="inline-form">
                  <input
                    type="text"
                    placeholder="0x... enter wallet address"
                    value={walletInput}
                    onChange={(e) => setWalletInput(e.target.value)}
                    className="portal-input"
                  />
                  <button
                    type="button"
                    onClick={() => handleLinkWallet(walletInput)}
                    disabled={busy}
                    className="portal-btn-primary"
                  >
                    Link Wallet
                  </button>
                </div>
              )}

              <hr style={{ margin: '1rem 0', borderColor: 'var(--border-subtle)' }} />

              <h4>RSA-OAEP 2048-bit Public Key</h4>
              {publicKey ? (
                <div>
                  <span className="success-badge">✓ Active Key Registered</span>
                  <div className="key-display font-mono" style={{ maxHeight: '100px', overflowY: 'auto', marginTop: '0.5rem' }}>
                    {publicKey}
                  </div>
                </div>
              ) : (
                <div>
                  <p className="box-note" style={{ color: 'var(--text-muted)' }}>
                    No RSA key registered. Generate a keypair so patients can envelope-encrypt AES file keys for you.
                  </p>
                  <button
                    type="button"
                    onClick={handleGenerateKeys}
                    disabled={busy}
                    className="portal-btn-primary"
                  >
                    🔑 Generate RSA-OAEP Key Pair
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Audit Trail */}
      {currentTab === 'audit' && (
        <AuditView
          events={auditEvents}
          title="Doctor Clinical Access Audit Trail"
          emptyMessage="No access events logged for this doctor account yet."
        />
      )}
    </div>
  );
}

export default DoctorDashboard;
