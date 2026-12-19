import { realMode } from './services/testNetworks';
import React, { useState, useEffect, useCallback } from 'react';
import './App.css';
import Navbar from './components/Navbar';
import LandingPortal from './components/LandingPortal';
import RoleAuthView from './components/RoleAuthView';
import PatientDashboard from './components/PatientDashboard';
import DoctorDashboard from './components/DoctorDashboard';
import AdminDashboard from './components/AdminDashboard';
import { networkInfo } from './api/transactions';
import { ensureWalletRole } from './services/web3Service';
import { authMe, authLogout } from './api/backend';

function App() {
  const [currentPath, setCurrentPath] = useState(window.location.pathname || '/');
  const [currentUser, setCurrentUser] = useState(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [connectedWallet, setConnectedWallet] = useState(null);
  const [activeSubTab, setActiveSubTab] = useState(null); // Managed sub-tab for dashboard navigation

  const [storage, setStorage] = useState('');
  const [chainMode, setChainMode] = useState('');
  useEffect(() => {
    let active = true;
    if (currentUser) networkInfo().then(({ mode, storage }) => {
      if (active) setStorage(storage);
      if (active) setChainMode(mode);
    }).catch(() => { if (active) setChainMode('unavailable'); });
    return () => { active = false; };
  }, [currentUser]);

  async function registerWallet() {
    try {
      await ensureWalletRole(await networkInfo(), currentUser.walletAddress);
      window.alert('Wallet role verified on the selected network.');
    } catch (err) { window.alert('Registration not confirmed. ' + err.message); }
  }

  // HTML5 History navigation helper
  const navigate = useCallback((path) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setCurrentPath(path);
    window.scrollTo(0, 0);
  }, []);

  // Sync state on browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Verify and restore authenticated session on startup
  useEffect(() => {
    async function checkSession() {
      try {
        const user = await authMe();
        if (user) {
          setCurrentUser(user);
        }
      } catch (err) {
        console.warn('Session verification notice:', err);
      } finally {
        setIsCheckingAuth(false);
      }
    }
    checkSession();
  }, []);

  // Handle Logout
  async function handleLogout() {
    try {
      await authLogout();
    } catch (err) {
      console.warn('Logout warning:', err);
    }
    setConnectedWallet(null);
    setCurrentUser(null);
    setActiveSubTab(null);
    navigate('/');
  }

  // Handle successful login or registration
  function handleAuthSuccess(user) {
    setCurrentUser(user);
    if (user.role === 'PATIENT') {
      setActiveSubTab('records');
      navigate('/patient/dashboard');
    } else if (user.role === 'DOCTOR') {
      setActiveSubTab('authorized-patients');
      navigate('/doctor/dashboard');
    } else if (user.role === 'HOSPITAL_ADMIN') {
      setActiveSubTab('overview');
      navigate('/admin/dashboard');
    } else {
      navigate('/');
    }
  }

  // Strict Role-Based Protected Route Guarding
  useEffect(() => {
    if (isCheckingAuth) return;

    const path = currentPath;

    // 1. If unauthenticated and accessing protected dashboards, redirect to portal selection
    if (!currentUser) {
      if (path.startsWith('/patient/')) {
        navigate('/portal/patient');
      } else if (path.startsWith('/doctor/')) {
        navigate('/portal/doctor');
      } else if (path.startsWith('/admin/')) {
        navigate('/portal/admin');
      }
      return;
    }

    // 2. If authenticated, enforce strict role isolation across dashboards
    const role = currentUser.role;

    if (role === 'PATIENT') {
      if (path.startsWith('/doctor/') || path.startsWith('/admin/')) {
        navigate('/patient/dashboard');
      } else if (path === '/' || path.startsWith('/portal/')) {
        navigate('/patient/dashboard');
      }
    } else if (role === 'DOCTOR') {
      if (path.startsWith('/patient/') || path.startsWith('/admin/')) {
        navigate('/doctor/dashboard');
      } else if (path === '/' || path.startsWith('/portal/')) {
        navigate('/doctor/dashboard');
      }
    } else if (role === 'HOSPITAL_ADMIN') {
      if (path.startsWith('/patient/') || path.startsWith('/doctor/')) {
        navigate('/admin/dashboard');
      } else if (path === '/' || path.startsWith('/portal/')) {
        navigate('/admin/dashboard');
      }
    }
  }, [currentPath, currentUser, isCheckingAuth, navigate]);

  // Loading Screen while verifying session on startup
  if (isCheckingAuth) {
    return (
      <div className="app-loading-screen">
        <div className="loading-spinner-box">
          <div className="spinner-glow"></div>
          <div className="brand-logo-icon">🛡️</div>
          <h2>MedChain L2</h2>
          <p>Verifying secure healthcare session...</p>
        </div>
      </div>
    );
  }

  // Routing Switcher based on currentPath
  function renderMainContent() {
    // --- 1. Root Landing: Portal Selection ---
    if (currentPath === '/') {
      return (
        <LandingPortal
          onSelectRole={(role) => navigate(`/portal/${role}`)}
        />
      );
    }

    // --- 2. Role Authentication Views (/portal/:role, /portal/:role/login, /portal/:role/register) ---
    if (currentPath === '/portal/patient' || currentPath === '/portal/patient/login') {
      return (
        <RoleAuthView
          role="patient"
          mode="login"
          onBackToRole={() => navigate('/')}
          onSwitchMode={(m) => navigate(`/portal/patient/${m}`)}
          onAuthSuccess={handleAuthSuccess}
        />
      );
    }

    if (currentPath === '/portal/patient/register') {
      return (
        <RoleAuthView
          role="patient"
          mode="register"
          onBackToRole={() => navigate('/')}
          onSwitchMode={(m) => navigate(`/portal/patient/${m}`)}
          onAuthSuccess={handleAuthSuccess}
        />
      );
    }

    if (currentPath === '/portal/doctor' || currentPath === '/portal/doctor/login') {
      return (
        <RoleAuthView
          role="doctor"
          mode="login"
          onBackToRole={() => navigate('/')}
          onSwitchMode={(m) => navigate(`/portal/doctor/${m}`)}
          onAuthSuccess={handleAuthSuccess}
        />
      );
    }

    if (currentPath === '/portal/doctor/register') {
      return (
        <RoleAuthView
          role="doctor"
          mode="register"
          onBackToRole={() => navigate('/')}
          onSwitchMode={(m) => navigate(`/portal/doctor/${m}`)}
          onAuthSuccess={handleAuthSuccess}
        />
      );
    }

    if (currentPath === '/portal/admin' || currentPath === '/portal/admin/login') {
      return (
        <RoleAuthView
          role="admin"
          mode="login"
          onBackToRole={() => navigate('/')}
          onSwitchMode={() => navigate('/portal/admin/login')}
          onAuthSuccess={handleAuthSuccess}
        />
      );
    }

    // --- 4. Protected Role Dashboards ---
    if (currentPath.startsWith('/patient/') && currentUser?.role === 'PATIENT') {
      return (
        <PatientDashboard
          chainMode={chainMode}
          connectedWallet={connectedWallet}
          currentUser={currentUser}
          activeSubTab={activeSubTab || 'records'}
          onSelectSubTab={setActiveSubTab}
        />
      );
    }

    if (currentPath.startsWith('/doctor/') && currentUser?.role === 'DOCTOR') {
      return (
        <DoctorDashboard
          connectedWallet={connectedWallet}
          currentUser={currentUser}
          activeSubTab={activeSubTab || 'authorized-patients'}
          onSelectSubTab={setActiveSubTab}
        />
      );
    }

    if (currentPath.startsWith('/admin/') && currentUser?.role === 'HOSPITAL_ADMIN') {
      return (
        <AdminDashboard
          currentUser={currentUser}
          activeSubTab={activeSubTab || 'overview'}
          onSelectSubTab={setActiveSubTab}
        />
      );
    }


    // Fallback: Default to landing portal
    return (
      <LandingPortal
        onSelectRole={(role) => navigate(`/portal/${role}`)}
      />
    );
  }

  return (
    <div className="app-shell">
      {import.meta.env.VITE_HOSTED === 'true' && <div className="portal-selection-section">
        Academic testnet · Use only synthetic records and dedicated test wallets
      </div>}
      <Navbar
        currentUser={currentUser}
        activeSubTab={activeSubTab}
        onSelectSubTab={setActiveSubTab}
        connectedWallet={connectedWallet}
        onWalletConnected={setConnectedWallet}
        onWalletDisconnected={() => setConnectedWallet(null)}
        onLogout={handleLogout}
        onNavigateHome={() => {
          if (currentUser) {
            if (currentUser.role === 'PATIENT') navigate('/patient/dashboard');
            else if (currentUser.role === 'DOCTOR') navigate('/doctor/dashboard');
            else if (currentUser.role === 'HOSPITAL_ADMIN') navigate('/admin/dashboard');
          } else {
            navigate('/');
          }
        }}
      />

      <main className="app-main-content">
        {currentUser && (
          <div className="auth-banner">
            <span className="auth-banner-status">
              🟢 Authenticated as <strong>{currentUser.name}</strong> ({currentUser.email || currentUser.role})
            </span>
            <span className="auth-banner-session">
              {{ mock: 'Mock blockchain demo', offline: 'Blockchain offline', hardhat: 'Local Hardhat', arbitrumSepolia: 'Arbitrum Sepolia · Testnet', unavailable: 'Blockchain unavailable' }[chainMode]}
              {{ mock: ' · Mock IPFS', pinata: ' · Pinata IPFS', kubo: ' · Kubo IPFS' }[storage]}
              {realMode(chainMode) && currentUser.walletAddress && (
                <button className="btn btn-secondary btn-sm" onClick={registerWallet}>Verify wallet role</button>
              )}
              {' · '}🔒 Argon2id Session Active (HttpOnly Cookie Protected)
            </span>
          </div>
        )}

        {renderMainContent()}
      </main>

      <footer className="app-footer">
        <div className="footer-content">
          <span>🔒 A Patient-Centric Blockchain-Based Framework with Layer-2 Integration for Secure and Scalable Healthcare Data Management</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
