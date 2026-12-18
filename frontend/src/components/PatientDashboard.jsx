import TransactionHash from './TransactionHash';
import { realMode } from '../services/testNetworks';
// Module 3, 4, 5, 6, 9, 12, 13: Patient Healthcare Portal
// Strict Session-Bound Architecture:
// - All operations strictly bound to authenticated patient session (currentUser)
// - NO patient switcher, selector, or cross-account leakage
// - AES-256 encrypted medical record uploads to IPFS (Stage 1)
// - MetaMask on-chain record registration via addRecord(cid) (Stage 2)
// - Patient-controlled Doctor Access Management (Unique Doctor ID verification & 2-step grant/revoke)
// - Decrypted download of their own records
// - Immutable audit trail viewing

import React, { useState, useEffect, useCallback } from 'react';
import {
  linkWallet,
  uploadRecord,
  fetchRecordsForPatient,
  encryptedFileDownloadUrl,
  downloadDecryptedRecord,
  fetchAuditLogs,
} from '../api/backend';
import AuditView from './AuditView';
import WalletConnect from './WalletConnect';
import DoctorAccessManagement from './DoctorAccessManagement';
import { openOperations, checkOperation } from '../api/transactions';

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function PatientDashboard({ chainMode, connectedWallet, currentUser, activeSubTab, onSelectSubTab }) {
  const patientId = currentUser?.id;
  const [patientWallet, setPatientWallet] = useState(currentUser?.walletAddress || null);
  const [walletInput, setWalletInput] = useState('');
  const [pending, setPending] = useState([]);
  const [refresh, setRefresh] = useState(0);
  const [records, setRecords] = useState([]);
  const [file, setFile] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);

  const [internalActiveTab, setInternalActiveTab] = useState('records');
  const activeTab = activeSubTab || internalActiveTab;
  const setActiveTab = onSelectSubTab || setInternalActiveTab;
  const [statusMessage, setStatusMessage] = useState(null);
  const [statusType, setStatusType] = useState('info');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (currentUser?.walletAddress) {
      setPatientWallet(currentUser.walletAddress);
    }
  }, [currentUser]);

  const loadPatientData = useCallback(async () => {
    if (!patientId) {
      setRecords([]);
      setAuditEvents([]);
      return;
    }
    try {
      // 1. Records strictly for this authenticated patient
      const recs = await fetchRecordsForPatient(patientId);
      setRecords(recs || []);

      // 2. Audit logs strictly for this authenticated patient
      try {
        const logs = await fetchAuditLogs({ patientId });
        setAuditEvents(logs || []);
      } catch {
        setAuditEvents([]);
      }
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    }
  }, [patientId]);

  useEffect(() => {
    loadPatientData();
  }, [loadPatientData]);

  const loadPending = useCallback(async () => {
    if (!realMode(chainMode) && chainMode !== 'unavailable') return;
    try {
      setPending((await openOperations()).pending);
    } catch {
      setStatusType('error');
      setStatusMessage('Unable to check pending transactions.');
    }
  }, [chainMode]);

  useEffect(() => { loadPending(); }, [loadPending]);

  async function reconcile(op, cancel, manual = false) {
    const hash = manual ? window.prompt('Enter only a public transaction hash from this wallet. Never enter a private key.')?.trim() : '';
    if (manual && !hash) return;
    if (manual && !/^0x[a-f0-9]{64}$/i.test(hash)) {
      setStatusType('error');
      setStatusMessage('Invalid transaction hash.');
      return;
    }
    if (cancel && !window.confirm('Only cancel if you never signed this request. A blockchain transfer cannot be undone.')) return;
    setBusy(true);
    try {
      const result = await checkOperation(op.id, manual ? { txHash: hash } : { cancel });
      setStatusType(result.status === 'confirmed' ? 'success' : 'info');
      setStatusMessage(result.status === 'confirmed' ? 'Transaction verified and saved.'
        : result.status === 'cancelled' ? 'Unsigned request cancelled.' : 'No confirmation yet. Check again later.');
    } catch (err) {
      setStatusType(err.pending ? 'info' : 'error');
      setStatusMessage(err.message);
    } finally {
      await loadPending();
      await loadPatientData();
      setRefresh(value => value + 1);
      setBusy(false);
    }
  }

  async function handleLinkWallet(addrToLink) {
    const targetAddr = addrToLink || walletInput.trim();
    if (!patientId) {
      setStatusType('error');
      setStatusMessage('Authentication session missing. Please log in.');
      return;
    }
    if (!targetAddr) {
      setStatusType('error');
      setStatusMessage('Enter a valid wallet address.');
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      await linkWallet({ userId: patientId, walletAddress: targetAddr });
      setPatientWallet(targetAddr);
      setStatusType('success');
      setStatusMessage('Wallet linked to your patient profile.');
      setWalletInput('');
      await loadPatientData();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (!patientId) {
      setStatusType('error');
      setStatusMessage('Session missing. Please log in.');
      return;
    }
    if (!file) {
      setStatusType('error');
      setStatusMessage('Please select a medical file to upload.');
      return;
    }

    setBusy(true);
    setStatusMessage(null);
    try {
      setStatusMessage(realMode(chainMode)
        ? 'Encrypting and storing the file. Confirm registration with the linked wallet when prompted.'
        : 'Encrypting and storing the file…');
      setStatusType('info');
      const record = await uploadRecord({ patientId, file });
      setStatusType('success');
      setStatusMessage(realMode(record.mode)
        ? `Encrypted and registered as record #${record.onChainRecordId} (tx: ${record.txHash.slice(0, 12)}…).`
        : `${record.mode === 'mock' ? 'Mock demo' : 'Offline'} · Encrypted file saved. No real transaction sent.`);

      setFile(null);
      await loadPatientData();
      setActiveTab('records');
    } catch (err) {
      setStatusType(err.pending ? 'info' : 'error');
      setStatusMessage(err.message);
    } finally {
      await loadPending();
      setBusy(false);
    }
  }

  async function handleDownloadDecrypted(rec) {
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await downloadDecryptedRecord({
        recordId: rec.id,
        requesterId: patientId,
        defaultFilename: rec.originalFilename,
      });
      setStatusType('success');
      setStatusMessage(`Decrypted & downloaded "${res.filename}" (${res.sizeBytes} bytes).`);
      await loadPatientData();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(`Decryption failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal-container">
      <div className="portal-header">
        <div>
          <h2>Welcome, {currentUser?.name || 'Patient'}</h2>
          <p className="portal-subtitle">
            Complete sovereignty over your personal medical records, encryption keys, and healthcare provider access.
          </p>
        </div>
        {/* MetaMask wallet connection card */}
        <WalletConnect
          connectedWallet={connectedWallet}
          onConnected={(addr) => {
            if (patientId && addr && !patientWallet) {
              handleLinkWallet(addr);
            }
          }}
          onDisconnected={() => {}}
        />
      </div>

      {statusMessage && (
        <div className={`portal-alert alert-${statusType}`}>
          {statusType === 'error' ? '⚠️ ' : statusType === 'success' ? '✅ ' : 'ℹ️ '}
          {statusMessage}
        </div>
      )}

      {pending.map(op => (
        <div key={op.id} className="portal-alert alert-info">
          {op.method} · {op.status === 'pending' ? 'Pending' : 'Unconfirmed'} · {op.target.slice(0, 16)}…
          <button className="portal-btn-primary" disabled={busy} onClick={() => reconcile(op, false)}>Check transaction</button>
          {chainMode === 'arbitrumSepolia' && (
            <button disabled={busy} onClick={() => reconcile(op, false, true)}>Check wallet hash</button>
          )}
          {!op.txHash && <button disabled={busy} onClick={() => reconcile(op, true)}>Cancel unsigned request</button>}
        </div>
      ))}

      {/* Patient Profile & Blockchain Identity Card */}
      <div className="portal-card">
        <div className="portal-card-header">
          <h3>👤 My Patient Profile & Blockchain Identity</h3>
        </div>
        <div className="profile-grid">
          <div>
            <div className="identity-info-box" style={{ padding: '0.5rem 0' }}>
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Full Name:</strong>{' '}
                <span style={{ fontWeight: 600, fontSize: '1.05rem' }}>{currentUser?.name}</span>
              </p>
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Account Email:</strong>{' '}
                <span>{currentUser?.email || 'N/A'}</span>
              </p>
              <p style={{ margin: '0' }}>
                <strong style={{ color: 'var(--text-muted)' }}>Role:</strong>{' '}
                <span className="role-tag role-patient" style={{ display: 'inline-block' }}>PATIENT (RECORD OWNER)</span>
              </p>
            </div>
          </div>

          <div className="key-management-box">
            <h4>Blockchain Wallet Address</h4>
            <p className="box-note">
              <strong>Linked Wallet:</strong>{' '}
              {patientWallet ? (
                <span className="mono-badge">{patientWallet}</span>
              ) : (
                <span className="warning-badge">No wallet linked</span>
              )}
            </p>

            {connectedWallet && patientWallet !== connectedWallet && (
              <button
                className="portal-btn-accent"
                onClick={() => handleLinkWallet(connectedWallet)}
                disabled={busy}
                style={{ marginBottom: '0.75rem' }}
              >
                🦊 Link Connected MetaMask ({connectedWallet.slice(0, 6)}...{connectedWallet.slice(-4)})
              </button>
            )}

            {!patientWallet && (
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
          className={`subtab-btn ${activeTab === 'records' ? 'active' : ''}`}
          onClick={() => setActiveTab('records')}
        >
          📁 My Medical Records ({records.length})
        </button>
        <button
          className={`subtab-btn ${activeTab === 'upload' ? 'active' : ''}`}
          onClick={() => setActiveTab('upload')}
        >
          ⬆️ Upload Medical Record
        </button>
        <button
          className={`subtab-btn ${activeTab === 'access' ? 'active' : ''}`}
          onClick={() => setActiveTab('access')}
        >
          🔐 Doctor Access Management
        </button>
        <button
          className={`subtab-btn ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
        >
          📋 Audit Trail History ({auditEvents.length})
        </button>
      </div>

      {/* 1. Records Tab */}
      {activeTab === 'records' && (
        <div className="portal-card">
          <div className="portal-card-header">
            <h3>My Medical Records Stored Off-Chain</h3>
            <p className="portal-card-sub">
              Encrypted with AES-256-GCM before upload to IPFS. Use synthetic files only. The backend encrypts each file before storage.
            </p>
          </div>

          {records.length === 0 ? (
            <div className="empty-notice">
              <p>No medical records uploaded yet.</p>
              <button className="portal-btn-primary" onClick={() => setActiveTab('upload')}>
                Upload your first medical record
              </button>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="portal-table">
                <thead>
                  <tr>
                    <th>Filename</th>
                    <th>Type</th>
                    <th>Size</th>
                    <th>IPFS Storage (CID)</th>
                    <th>On-Chain Tx</th>
                    <th>Uploaded</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.originalFilename}</strong>
                      </td>
                      <td>
                        <span className="mime-badge">{r.mimeType}</span>
                      </td>
                      <td>{formatSize(r.sizeBytes)}</td>
                      <td>
                        <span className="mono-badge" title={r.cid}>
                          {r.cid.slice(0, 14)}...
                        </span>
                        <span className="storage-tag">{r.isMockIpfs ? 'Local IPFS (Mock)' : r.ipfsMode === 'pinata' ? 'Pinata IPFS' : 'Kubo IPFS (Local)'}</span>
                      </td>
                      <td>
                        {r.txHash ? (
                          <span className="tx-hash-badge" title={r.txHash}>
                            <TransactionHash item={r}>{r.txHash.startsWith('0xmock') ? 'Mock demo' : r.txHash.slice(0, 10) + '…'}</TransactionHash>
                          </span>
                        ) : (
                          <span className="tx-none">—</span>
                        )}
                      </td>
                      <td>{new Date(r.uploadedAt).toLocaleDateString()}</td>
                      <td className="action-buttons-cell">
                        <button
                          className="portal-btn-primary action-decrypt-btn"
                          onClick={() => handleDownloadDecrypted(r)}
                          disabled={busy}
                        >
                          🔓 Decrypt &amp; View
                        </button>
                        <a
                          href={encryptedFileDownloadUrl(r.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="portal-link-secondary"
                        >
                          📦 Raw Encrypted File
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 2. Upload Tab */}
      {activeTab === 'upload' && (
        <div className="portal-card">
          <div className="portal-card-header">
            <h3>Upload &amp; Encrypt Medical File</h3>
            <p className="portal-card-sub">
              {chainMode === 'arbitrumSepolia' && (
                <>Public testnet. Use synthetic files only. Wallets, CIDs and permission events are public. </>
              )}
              <strong>Stage 1</strong>: File is AES-256-GCM encrypted on the backend and stored in IPFS.
              {realMode(chainMode) && (
                <> <strong>Stage 2</strong>: MetaMask will then register the CID on-chain via <code>addRecord(cid)</code>.</>
              )}
            </p>
          </div>

          <form onSubmit={handleUpload} className="upload-box-form">
            <div className="file-drop-zone">
              <span className="drop-icon">📄</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.txt"
                onChange={(e) => setFile(e.target.files[0] || null)}
                className="file-input-hidden"
                id="file-upload"
              />
              <label htmlFor="file-upload" className="file-input-label">
                {file ? file.name : 'Click to select a medical file'}
              </label>
              <p className="file-formats-hint">Supported: PDF, PNG, JPEG, TXT (Synthetic/demo data only)</p>
            </div>

            <button type="submit" disabled={busy || !file} className="portal-btn-primary upload-submit-btn">
              {busy ? '🔒 Encrypting & Pinning to IPFS...' : '🔒 Encrypt & Upload to IPFS'}
            </button>
          </form>
        </div>
      )}

      {/* 3. Access Management Tab */}
      {activeTab === 'access' && (
        <DoctorAccessManagement
          key={refresh}
          onActivity={loadPending}
        />
      )}

      {/* 4. Audit Tab */}
      {activeTab === 'audit' && (
        <AuditView
          events={auditEvents}
          title="My Personal Healthcare Audit Trail"
          emptyMessage="No access or upload activity logged for your records yet."
        />
      )}
    </div>
  );
}

export default PatientDashboard;
