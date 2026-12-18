import React from 'react';

function PortalRoleSelection({ role, onBack, onLogin, onRegister }) {
  const roleConfig = {
    patient: {
      title: 'Patient Portal',
      subtitle: 'Your health data. Your control.',
      icon: '🧑‍⚕️',
      tag: 'Self-Sovereign Health Records',
      badgeClass: 'patient',
      description:
        'As a patient, you retain sovereign cryptographic ownership of all your health records. Sign in with your registered account credentials or create a new patient profile.',
      allowRegister: true,
      registerLabel: 'Create Patient Account',
      loginLabel: 'Sign In to Patient Portal',
      features: [
        'Server-side AES-256-GCM encryption before IPFS storage',
        'Authorize specific clinical providers using Doctor ID',
        'Instantly revoke doctor permissions at any time',
        'Immutable cryptographic audit trail for all events',
      ],
    },
    doctor: {
      title: 'Healthcare Provider Portal',
      subtitle: 'Secure access to authorized patient records.',
      icon: '🩺',
      tag: 'Authorized Clinical Provider',
      badgeClass: 'doctor',
      description:
        'As a clinical provider, access records only for patients who have explicitly granted you permission. Each doctor is issued a unique Doctor ID (DOC-XXXXXX) for patient authorization.',
      allowRegister: true,
      registerLabel: 'Create Provider Account',
      loginLabel: 'Sign In to Provider Portal',
      features: [
        'Dedicated Doctor ID identifier (DOC-XXXXXX)',
        'Zero-knowledge RSA-OAEP per-record key exchange',
        'Strict multi-patient isolation and authorization scoping',
        'Compliant Layer-2 blockchain audit logging',
      ],
    },
    admin: {
      title: 'Hospital Administration',
      subtitle: 'Secure governance and system oversight.',
      icon: '🏥',
      tag: 'Hospital Governance & Security',
      badgeClass: 'admin',
      description:
        'Access hospital administration, user lifecycle management, patient-doctor access grant oversight, and system-wide security audit trails. Administrative accounts are strictly provisioned under hospital security governance.',
      allowRegister: false,
      registerLabel: null,
      loginLabel: 'Sign In to Administrator Portal',
      features: [
        'Comprehensive user lifecycle administration',
        'Patient-to-Doctor permission grant oversight',
        'Argon2id protected administrative credentials',
        'Immutable audit log monitoring and compliance',
      ],
    },
  };

  const config = roleConfig[role] || roleConfig.patient;

  return (
    <div className="role-selection-view">
      <div className="role-selection-card">
        <button className="auth-nav-back-btn" onClick={onBack} title="Return to Home">
          <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
            <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
          </svg>
          <span>Back to Portals</span>
        </button>

        <div className="role-selection-header">
          <div className="role-selection-icon-wrap">{config.icon}</div>
          <span className={`role-selection-tag-pill tag-${config.badgeClass}`}>{config.tag}</span>
          <h2 className="role-selection-title">{config.title}</h2>
          <p className="role-selection-subtitle">{config.subtitle}</p>
        </div>

        <p className="role-selection-desc">{config.description}</p>

        <div className="role-selection-features-box">
          <h4 className="features-box-heading">Key Architectural Controls</h4>
          <ul className="features-checklist">
            {config.features.map((feat, idx) => (
              <li key={idx}>
                <span className="check-icon">✓</span>
                <span>{feat}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="role-selection-actions">
          <button className="auth-submit-btn primary" onClick={onLogin}>
            🔑 {config.loginLabel}
          </button>

          {config.allowRegister ? (
            <button className="auth-submit-btn secondary" onClick={onRegister}>
              📝 {config.registerLabel}
            </button>
          ) : (
            <div className="admin-notice-box">
              <span className="notice-icon">🔒</span>
              <span>
                Public administrator registration is disabled for governance compliance. Administrator accounts are created via server-side bootstrap.
              </span>
            </div>
          )}
        </div>

        <div className="auth-card-security-footer">
          <div className="footer-security-chips">
            <span className="footer-chip">🔒 Argon2id Session</span>
            <span className="footer-chip">🛡️ AES-256-GCM</span>
            <span className="footer-chip">⛓️ Layer-2 Arbitrum Nitro</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PortalRoleSelection;
