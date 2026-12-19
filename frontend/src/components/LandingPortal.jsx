import React from 'react';

function LandingPortal({ onSelectRole }) {
  return (
    <div className="landing-portal-container">
      {/* Hero Header */}
      <header className="landing-hero">
        <div className="landing-badge">
          <span className="badge-pulse"></span>
          <span>Enterprise Healthcare Architecture</span>
        </div>
        <h1 className="landing-title">
          A Patient-Centric Blockchain-Based Healthcare Framework
        </h1>
        <p className="landing-subtitle">
          Secure, scalable medical data management with Layer-2 blockchain governance,
          end-to-end AES-256-GCM encryption, and decentralized IPFS storage.
        </p>

        {/* Security / Technology Indicators */}
        <div className="security-badges-row">
          <div className="security-badge-item">
            <span className="badge-icon">🔐</span>
            <div>
              <strong>AES-256-GCM</strong>
              <span>Clinical Confidentiality</span>
            </div>
          </div>
          <div className="security-badge-item">
            <span className="badge-icon">⛓️</span>
            <div>
              <strong>Blockchain Protected</strong>
              <span>Immutable Access Control</span>
            </div>
          </div>
          <div className="security-badge-item">
            <span className="badge-icon">📦</span>
            <div>
              <strong>IPFS Storage</strong>
              <span>Decentralized Repository</span>
            </div>
          </div>
          <div className="security-badge-item">
            <span className="badge-icon">⚡</span>
            <div>
              <strong>Layer-2 Scalability</strong>
              <span>Gas-Efficient Auditing</span>
            </div>
          </div>
        </div>
      </header>

      {/* Role Selection Cards Grid */}
      <section className="portal-selection-section">
        <div className="reviewer-entry">
          <a className="portal-btn-primary" href="/reviewer.html">Reviewer Demo →</a>
          <span>Try all three roles with fictional records. No login or MetaMask required.</span>
          {import.meta.env.VITE_HOSTED === 'true' &&
            <a href="/reviewer-offline.html" download>Save offline demo</a>}
        </div>
        <h2 className="section-heading">Select Your Portal</h2>
        <p className="section-subheading">
          Choose your authorized role to access dedicated healthcare services and records.
        </p>

        <div className="role-cards-grid">
          {/* 1. Patient Portal Card */}
          <div className="role-card patient-card" onClick={() => onSelectRole('patient')}>
            <div className="role-card-header">
              <div className="role-icon-box patient-icon">👤</div>
              <span className="role-card-tag">Self-Sovereign</span>
            </div>
            <h3 className="role-card-title">PATIENT PORTAL</h3>
            <p className="role-card-desc">
              Securely manage and control your personal medical records.
            </p>
            <ul className="role-card-features">
              <li>✓ Full client-side AES-256 record encryption</li>
              <li>✓ Authorize specific doctors via unique Doctor ID</li>
              <li>✓ Revoke clinical access permissions anytime</li>
              <li>✓ Immutable cryptographic audit trail</li>
            </ul>
            <button
              className="btn btn-primary role-card-btn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectRole('patient');
              }}
            >
              Continue to Patient Portal →
            </button>
          </div>

          {/* 2. Doctor Portal Card */}
          <div className="role-card doctor-card" onClick={() => onSelectRole('doctor')}>
            <div className="role-card-header">
              <div className="role-icon-box doctor-icon">🩺</div>
              <span className="role-card-tag">Clinical Provider</span>
            </div>
            <h3 className="role-card-title">DOCTOR PORTAL</h3>
            <p className="role-card-desc">
              Access medical records only for patients who have authorized you.
            </p>
            <ul className="role-card-features">
              <li>✓ Verified unique Doctor ID (DOC-XXXXXX)</li>
              <li>✓ Scoped to explicitly authorized patient records</li>
              <li>✓ Zero-knowledge RSA-OAEP key unwrapping</li>
              <li>✓ Strict multi-patient authorization isolation</li>
            </ul>
            <button
              className="btn btn-primary role-card-btn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectRole('doctor');
              }}
            >
              Continue to Doctor Portal →
            </button>
          </div>

          {/* 3. Hospital Admin Card */}
          <div className="role-card admin-card" onClick={() => onSelectRole('admin')}>
            <div className="role-card-header">
              <div className="role-icon-box admin-icon">🏥</div>
              <span className="role-card-tag">System Governance</span>
            </div>
            <h3 className="role-card-title">ADMINISTRATOR PORTAL</h3>
            <p className="role-card-desc">
              Manage users, security, system configuration and audit operations.
            </p>
            <ul className="role-card-features">
              <li>✓ Controlled administrative provisioning</li>
              <li>✓ Hospital user & credential management</li>
              <li>✓ Real-time patient-doctor grant oversight</li>
              <li>✓ System-wide immutable security event logs</li>
            </ul>
            <button
              className="btn btn-primary role-card-btn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectRole('admin');
              }}
            >
              Continue to Admin Portal →
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default LandingPortal;
