import React, { useState, useEffect, useCallback } from 'react';
import {
  verifyDoctorById,
  grantAccessByDoctorId,
  revokeAccessByDoctorId,
  fetchPatientAuthorizedDoctors,
} from '../api/backend';
import { grantAccessOnChain, revokeAccessOnChain } from '../services/web3Service';

function DoctorAccessManagement({ currentUser, connectedWallet }) {
  const [doctorIdInput, setDoctorIdInput] = useState('');
  const [verifiedDoctor, setVerifiedDoctor] = useState(null);
  const [authorizedDoctors, setAuthorizedDoctors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [statusType, setStatusType] = useState('info'); // 'success' | 'error' | 'info'

  const loadAuthorizedDoctors = useCallback(async () => {
    setLoading(true);
    try {
      const docs = await fetchPatientAuthorizedDoctors();
      setAuthorizedDoctors(docs);
    } catch (err) {
      console.warn('Failed to load authorized doctors:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAuthorizedDoctors();
  }, [loadAuthorizedDoctors]);

  async function handleVerifyDoctor(e) {
    e.preventDefault();
    if (!doctorIdInput.trim()) return;

    setVerifying(true);
    setStatusMessage(null);
    setVerifiedDoctor(null);

    try {
      const doc = await verifyDoctorById(doctorIdInput.trim());
      setVerifiedDoctor(doc);
      setStatusType('info');
      setStatusMessage(`Doctor verified: ${doc.name} (${doc.doctorId}). Click "Confirm & Grant Access" to authorize.`);
    } catch (err) {
      setStatusType('error');
      setStatusMessage(err.message || 'No registered doctor found with that Doctor ID.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleGrantAccess(docToGrant) {
    const target = docToGrant || verifiedDoctor;
    if (!target) return;

    setActionBusy(true);
    setStatusMessage(null);

    try {
      // 1. Backend SQLite Grant
      const res = await grantAccessByDoctorId({ doctorId: target.doctorId });

      // 2. On-chain sync if MetaMask is connected
      if (connectedWallet && target.walletAddress) {
        try {
          await grantAccessOnChain(target.walletAddress, connectedWallet);
        } catch (chainErr) {
          console.warn('Blockchain on-chain sync note:', chainErr.message);
        }
      }

      setStatusType('success');
      setStatusMessage(`Access successfully granted to ${target.name} (${target.doctorId})!`);
      setVerifiedDoctor(null);
      setDoctorIdInput('');
      await loadAuthorizedDoctors();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(`Failed to grant access: ${err.message}`);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRevokeAccess(doc) {
    if (!window.confirm(`Are you sure you want to revoke medical record access for ${doc.doctorName}?`)) {
      return;
    }

    setActionBusy(true);
    setStatusMessage(null);

    try {
      // 1. Backend SQLite Revocation
      await revokeAccessByDoctorId({ doctorId: doc.doctorId });

      // 2. On-chain sync if MetaMask is connected
      if (connectedWallet && doc.doctorAddress) {
        try {
          await revokeAccessOnChain(doc.doctorAddress, connectedWallet);
        } catch (chainErr) {
          console.warn('Blockchain on-chain sync note:', chainErr.message);
        }
      }

      setStatusType('success');
      setStatusMessage(`Access revoked for ${doc.doctorName} (${doc.doctorId}).`);
      await loadAuthorizedDoctors();
    } catch (err) {
      setStatusType('error');
      setStatusMessage(`Failed to revoke access: ${err.message}`);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="doctor-access-management-container">
      <div className="section-header-row">
        <div>
          <h3 className="section-title">🩺 Doctor Access Management</h3>
          <p className="section-desc">
            You have sovereign control over which healthcare providers can decrypt and view your records.
            Authorize doctors using their verified <strong>Doctor ID (DOC-XXXXXX)</strong>.
          </p>
        </div>
      </div>

      {statusMessage && (
        <div className={`auth-alert auth-alert-${statusType}`}>
          {statusMessage}
        </div>
      )}

      {/* Step 1: Doctor Verification & Grant Card */}
      <div className="doc-verify-box card-glass">
        <h4 className="card-subheading">Authorize a Healthcare Provider</h4>
        <form onSubmit={handleVerifyDoctor} className="doc-verify-form">
          <div className="doc-input-wrap">
            <label className="input-label">Enter Doctor ID</label>
            <div className="input-with-button">
              <input
                type="text"
                placeholder="e.g. DOC-7F42A9"
                value={doctorIdInput}
                onChange={(e) => setDoctorIdInput(e.target.value.toUpperCase())}
                className="doc-id-input font-mono"
                required
              />
              <button type="submit" className="btn btn-primary" disabled={verifying}>
                {verifying ? 'Verifying...' : '🔍 Verify Doctor'}
              </button>
            </div>
            <span className="form-hint">
              Ask your doctor for their unique 6-character public Doctor ID.
            </span>
          </div>
        </form>

        {/* Step 2: Verification Result & Explicit Confirmation */}
        {verifiedDoctor && (
          <div className="verified-doctor-card">
            <div className="verified-doc-header">
              <div className="verified-doc-avatar">🩺</div>
              <div>
                <span className="verified-tag">✓ Doctor Verified</span>
                <h4 className="verified-doc-name">{verifiedDoctor.name}</h4>
                <div className="verified-doc-id">Doctor ID: <code>{verifiedDoctor.doctorId}</code></div>
              </div>
            </div>

            <div className="verified-doc-details">
              <span>Status: <strong className="text-success">{verifiedDoctor.status}</strong></span>
              {verifiedDoctor.hasWallet ? (
                <span className="text-muted">Linked Wallet: {verifiedDoctor.walletAddress.slice(0, 10)}...</span>
              ) : (
                <span className="text-warning">⚠️ Wallet not yet linked by doctor</span>
              )}
            </div>

            <div className="verified-actions">
              <button
                type="button"
                className="btn btn-success"
                onClick={() => handleGrantAccess(verifiedDoctor)}
                disabled={actionBusy}
              >
                {actionBusy ? 'Granting Access...' : `✓ Confirm & Grant Access to ${verifiedDoctor.name}`}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setVerifiedDoctor(null)}
                disabled={actionBusy}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Authorized Doctors List */}
      <div className="authorized-doctors-section">
        <div className="section-sub-header">
          <h4 className="card-subheading">Authorized Doctors ({authorizedDoctors.length})</h4>
          <button className="btn btn-sm btn-secondary" onClick={loadAuthorizedDoctors} disabled={loading}>
            🔄 Refresh
          </button>
        </div>

        {loading ? (
          <div className="loading-state-box">Loading authorized doctors...</div>
        ) : authorizedDoctors.length === 0 ? (
          <div className="empty-state-box">
            <span>🛡️</span>
            <p>No doctors have been authorized yet.</p>
            <small>Enter a Doctor ID above to grant clinical record access.</small>
          </div>
        ) : (
          <div className="authorized-doctors-grid">
            {authorizedDoctors.map((doc, idx) => {
              const isActive = doc.status === 'ACTIVE';
              return (
                <div key={idx} className={`authorized-doc-card ${isActive ? 'doc-active' : 'doc-revoked'}`}>
                  <div className="doc-card-top">
                    <div className="doc-avatar-sm">🩺</div>
                    <div className="doc-meta">
                      <h4 className="doc-name">{doc.doctorName}</h4>
                      <span className="doc-id-badge font-mono">{doc.doctorId}</span>
                    </div>
                    <span className={`badge ${isActive ? 'badge-role-patient' : 'badge-role-doctor'}`}>
                      {doc.status}
                    </span>
                  </div>

                  <div className="doc-card-body">
                    <div className="doc-card-info-row">
                      <span>Doctor Address:</span>
                      <code className="font-mono">
                        {doc.doctorAddress ? `${doc.doctorAddress.slice(0, 8)}...${doc.doctorAddress.slice(-6)}` : 'Not linked'}
                      </code>
                    </div>
                    {doc.grantedAt && (
                      <div className="doc-card-info-row">
                        <span>Updated:</span>
                        <span>{new Date(doc.grantedAt).toLocaleString()}</span>
                      </div>
                    )}
                    {doc.txHash && (
                      <div className="doc-card-info-row">
                        <span>Blockchain Tx:</span>
                        <code className="font-mono text-muted">{doc.txHash.slice(0, 10)}...</code>
                      </div>
                    )}
                  </div>

                  <div className="doc-card-actions">
                    {isActive ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm full-width-btn"
                        onClick={() => handleRevokeAccess(doc)}
                        disabled={actionBusy}
                      >
                        ⛔ Revoke Access
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm full-width-btn"
                        onClick={() => handleGrantAccess({ doctorId: doc.doctorId, name: doc.doctorName, walletAddress: doc.doctorAddress })}
                        disabled={actionBusy}
                      >
                        ✓ Grant Access Again
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default DoctorAccessManagement;
