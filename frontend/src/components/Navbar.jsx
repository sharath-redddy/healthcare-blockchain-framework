import React from 'react';
import WalletConnect from './WalletConnect';

function Navbar({
  currentUser,
  activeSubTab,
  onSelectSubTab,
  connectedWallet,
  onWalletConnected,
  onWalletDisconnected,
  onLogout,
  onNavigateHome,
}) {
  const role = currentUser?.role;

  return (
    <nav className="navbar-container">
      {/* Brand */}
      <div className="navbar-brand" onClick={onNavigateHome} style={{ cursor: 'pointer' }}>
        <div className="brand-logo-icon">🛡️</div>
        <div>
          <span className="brand-title">MedChain L2</span>
          <span className="brand-badge">Healthcare Portal</span>
        </div>
      </div>

      {/* Role-Specific Navigation Links */}
      {currentUser && (
        <div className="navbar-tabs role-specific-nav">
          {/* Patient Role Navigation */}
          {role === 'PATIENT' && (
            <>
              <button
                className={`nav-tab-btn ${activeSubTab === 'records' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('records')}
              >
                <span>📁</span> My Records
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'upload' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('upload')}
              >
                <span>📤</span> Upload Record
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'access' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('access')}
              >
                <span>🩺</span> Doctor Access
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'audit' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('audit')}
              >
                <span>📋</span> Audit Activity
              </button>
            </>
          )}

          {/* Doctor Role Navigation */}
          {role === 'DOCTOR' && (
            <>
              <button
                className={`nav-tab-btn ${activeSubTab === 'authorized-patients' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('authorized-patients')}
              >
                <span>👥</span> Authorized Patients
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'records' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('records')}
              >
                <span>📂</span> Authorized Records
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'keys' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('keys')}
              >
                <span>🔑</span> RSA Keys & Wallet
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'audit' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('audit')}
              >
                <span>📋</span> Audit Logs
              </button>
            </>
          )}

          {/* Hospital Admin Role Navigation */}
          {role === 'HOSPITAL_ADMIN' && (
            <>
              <button
                className={`nav-tab-btn ${activeSubTab === 'overview' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('overview')}
              >
                <span>🏥</span> Overview
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'users' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('users')}
              >
                <span>👥</span> User Management
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'grants' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('grants')}
              >
                <span>🛡️</span> Access Grants
              </button>
              <button
                className={`nav-tab-btn ${activeSubTab === 'audit' ? 'active' : ''}`}
                onClick={() => onSelectSubTab('audit')}
              >
                <span>📜</span> System Audit
              </button>
            </>
          )}
        </div>
      )}

      {/* Right Side Actions: User Badge, Logout, MetaMask */}
      <div className="navbar-actions">
        {currentUser ? (
          <div className="auth-nav-profile">
            <div className="auth-nav-user-info">
              <span className="auth-nav-name">{currentUser.name}</span>
              <span className={`badge badge-role-${currentUser.role.toLowerCase()}`}>
                {currentUser.role}
              </span>
              {currentUser.doctorId && (
                <span className="badge badge-doc-id font-mono">
                  {currentUser.doctorId}
                </span>
              )}
            </div>
            <button
              className="btn btn-secondary btn-sm logout-btn"
              onClick={onLogout}
              title="Sign out of your session"
            >
              🚪 Sign Out
            </button>
          </div>
        ) : (
          <div className="portal-indicator-badge">
            <span>🔒 Enterprise Security Active</span>
          </div>
        )}

        <WalletConnect
          compact
          selectOnly={!currentUser}
          connectedWallet={connectedWallet}
          onConnected={onWalletConnected}
          onDisconnected={onWalletDisconnected}
        />
      </div>
    </nav>
  );
}

export default Navbar;
