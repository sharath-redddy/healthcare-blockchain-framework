import React, { useState, useMemo } from 'react';
import {
  authLogin,
  authRegister,
  authRequestPasswordReset,
  authResetPassword,
} from '../api/backend';

function RoleAuthView({
  role, // 'patient' | 'doctor' | 'admin'
  mode, // 'login' | 'register'
  onBackToRole,
  onSwitchMode,
  onAuthSuccess,
}) {
  const isDoctor = role === 'doctor';
  const isAdmin = role === 'admin';
  const isPatient = role === 'patient';

  // Backend role mapping
  const targetBackendRole = isAdmin ? 'HOSPITAL_ADMIN' : isDoctor ? 'DOCTOR' : 'PATIENT';

  const [currentMode, setCurrentMode] = useState(isAdmin ? 'login' : (mode || 'login')); // 'login' | 'register' | 'forgot'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Form inputs
  const [invite, setInvite] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Password reset state
  const [resetStep, setResetStep] = useState(1);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Doctor ID registration celebration state
  const [registeredDoctorId, setRegisteredDoctorId] = useState(null);
  const [copiedDoctorId, setCopiedDoctorId] = useState(false);
  const [registeredUserObj, setRegisteredUserObj] = useState(null);

  // Password strength evaluation matching backend authService.js exactly:
  // 1. Length >= 8
  // 2. Uppercase letter [A-Z]
  // 3. Number [0-9]
  // 4. Special character [!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]
  const passwordCriteria = useMemo(() => {
    return {
      minLength: password.length >= 8,
      hasUpper: /[A-Z]/.test(password),
      hasNumber: /[0-9]/.test(password),
      hasSpecial: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password),
    };
  }, [password]);

  const passwordScore = useMemo(() => {
    let score = 0;
    if (passwordCriteria.minLength) score++;
    if (passwordCriteria.hasUpper) score++;
    if (passwordCriteria.hasNumber) score++;
    if (passwordCriteria.hasSpecial) score++;
    return score;
  }, [passwordCriteria]);

  const passwordStrengthLabel = useMemo(() => {
    if (!password) return '';
    if (passwordScore <= 1) return 'Weak';
    if (passwordScore === 2) return 'Fair';
    if (passwordScore === 3) return 'Good';
    return 'Strong';
  }, [password, passwordScore]);

  function clearMessages() {
    setError(null);
    setSuccessMsg(null);
  }

  function handleModeChange(newMode) {
    if (isAdmin && newMode === 'register') return;
    clearMessages();
    setCurrentMode(newMode);
    if (onSwitchMode) onSwitchMode(newMode);
  }

  async function handleLogin(e) {
    e.preventDefault();
    clearMessages();
    setLoading(true);

    try {
      const result = await authLogin({ email: email.trim(), password, expectedRole: targetBackendRole });
      const user = result.user;

      // Verify role matches selected portal
      if (user.role !== targetBackendRole) {
        setError(
          `Access Denied: Your account role is "${user.role}", which cannot sign in through the ${role.toUpperCase()} portal. Please use the appropriate portal.`
        );
        setLoading(false);
        return;
      }

      onAuthSuccess(user);
    } catch (err) {
      if (err.status === 423) {
        setError(
          'Your account is temporarily locked after multiple unsuccessful attempts. Please wait 15 minutes before trying again.'
        );
      } else {
        setError(err.message || 'Email or password is incorrect.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    clearMessages();

    if (isAdmin) {
      setError('Hospital Administrator accounts cannot be registered publicly.');
      return;
    }

    if (!name.trim()) {
      setError('Full name is required.');
      return;
    }

    if (!email.trim()) {
      setError('Email address is required.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (passwordScore < 4) {
      setError('Please ensure your password meets all 4 security requirements.');
      return;
    }

    setLoading(true);

    try {
      const createdUser = await authRegister({
        invite: invite || undefined,
        name: name.trim(),
        email: email.trim(),
        password,
        role: targetBackendRole, // Strictly forced based on portal
      });

      // Automatically sign in the user
      const loginResult = await authLogin({ email: email.trim(), password, expectedRole: targetBackendRole });
      const authenticatedUser = loginResult.user || createdUser;

      if (isDoctor && createdUser.doctorId) {
        // Show the prominent Doctor ID celebration view
        setRegisteredDoctorId(createdUser.doctorId);
        setRegisteredUserObj(authenticatedUser);
      } else {
        setSuccessMsg('Your patient account has been created successfully. Redirecting...');
        setTimeout(() => {
          onAuthSuccess(authenticatedUser);
        }, 1000);
      }
    } catch (err) {
      setError(err.message || 'Registration failed. Please check your information.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestReset(e) {
    e.preventDefault();
    clearMessages();
    setLoading(true);

    try {
      const result = await authRequestPasswordReset({ email: email.trim() });
      setSuccessMsg(result.message || 'Password reset token generated.');
      if (result.resetToken) {
        setResetToken(result.resetToken);
      }
      setResetStep(2);
    } catch (err) {
      setError(err.message || 'Failed to request reset token.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e) {
    e.preventDefault();
    clearMessages();
    setLoading(true);

    try {
      await authResetPassword({ token: resetToken.trim(), newPassword });
      setSuccessMsg('Password has been reset successfully. You can now sign in.');
      setTimeout(() => {
        handleModeChange('login');
      }, 1500);
    } catch (err) {
      setError(err.message || 'Failed to reset password. Token may be invalid or expired.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyDoctorId() {
    if (!registeredDoctorId) return;
    try {
      await navigator.clipboard.writeText(registeredDoctorId);
      setCopiedDoctorId(true);
      setTimeout(() => setCopiedDoctorId(false), 2500);
    } catch {
      // Fallback if clipboard API is unavailable
      setCopiedDoctorId(true);
      setTimeout(() => setCopiedDoctorId(false), 2500);
    }
  }

  // Role Metadata & Highlights
  const roleMeta = {
    patient: {
      tag: 'Patient Portal',
      title: 'Patient Portal',
      subtitle: 'Your health data. Your control.',
      heroTitle: 'Self-Sovereign Health Records',
      heroDesc: 'Cryptographically protected, patient-governed medical records with granular doctor access control and instant revocation.',
      heroBadge: 'Personal Healthcare Security',
      securityNotice: 'Your healthcare identity is protected by encrypted authentication and patient-controlled access.',
      highlights: [
        { icon: '🛡️', title: 'Self-Sovereign Ownership', text: 'You retain cryptographic ownership of all uploaded medical documents.' },
        { icon: '🔐', title: 'Client-Side AES-256-GCM', text: 'Records are encrypted before storage so unapproved entities never see plaintext.' },
        { icon: '🩺', title: 'Doctor ID Authorization', text: 'Grant access to trusted doctors using their unique DOC-XXXXXX identifier.' },
        { icon: '⚡', title: 'Instant Permission Revocation', text: 'Revoke clinical access anytime with immediate blockchain-enforced cutoff.' },
      ],
    },
    doctor: {
      tag: 'Healthcare Provider Portal',
      title: 'Healthcare Provider Portal',
      subtitle: 'Secure access to authorized patient records.',
      heroTitle: 'Clinical Access & Verification',
      heroDesc: 'Authorized provider portal strictly scoped to patients who have explicitly granted access using your verified Doctor ID.',
      heroBadge: 'Clinical Provider Security',
      securityNotice: 'Clinical sessions are bound to your verified Doctor identity and monitored via blockchain audit trail.',
      highlights: [
        { icon: '🩺', title: 'Doctor ID Identification', text: 'Unique, server-verified DOC-XXXXXX identifier assigned to each provider.' },
        { icon: '🔑', title: 'Zero-Knowledge RSA-OAEP', text: 'Receive per-record cryptographic keys unwrapped securely for your profile.' },
        { icon: '🚫', title: 'Strict Patient Isolation', text: 'Access is isolated to authorizing patients; unauthorized records are inaccessible.' },
        { icon: '📋', title: 'Audited Clinical Inquiries', text: 'Every retrieval and decryption event is immutably logged on Layer-2.' },
      ],
    },
    admin: {
      tag: 'Hospital Administration',
      title: 'Hospital Administration',
      subtitle: 'Secure governance and system oversight.',
      heroTitle: 'Healthcare Governance & Oversight',
      heroDesc: 'Enterprise administrative gateway for user lifecycle governance, patient-doctor permission monitoring, and system compliance.',
      heroBadge: 'Restricted System Governance',
      securityNotice: 'Administrative access is restricted to authorized personnel. All operations are immutably logged.',
      highlights: [
        { icon: '🏥', title: 'User Lifecycle Management', text: 'Securely provision, oversee, and decommission patients, doctors, and admins.' },
        { icon: '⚖️', title: 'Permission Grant Oversight', text: 'Inspect real-time active patient-doctor authorizations and policy compliance.' },
        { icon: '🔒', title: 'Protected Argon2id Storage', text: 'Zero public registration surface with server-side bootstrap governance.' },
        { icon: '📜', title: 'Immutable Audit Trail', text: 'Full operational logging without recording passwords or cryptographic secrets.' },
      ],
    },
  };

  const meta = roleMeta[role] || roleMeta.patient;

  return (
    <div className="role-auth-layout">
      {/* ========================================================================= */}
      {/* 1. LEFT COLUMN: Healthcare & Security Hero Information (Desktop / Tablet) */}
      {/* ========================================================================= */}
      <aside className={`auth-hero-sidebar role-${role}`}>
        <div className="sidebar-backdrop-glow"></div>

        <button className="auth-nav-back-btn" onClick={onBackToRole} title="Return to Portal Selection">
          <svg className="nav-back-icon" viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
            <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
          </svg>
          <span>Back to Portals</span>
        </button>

        <div className="sidebar-hero-header">
          <div className="sidebar-badge">
            <span className="sidebar-badge-dot"></span>
            <span>{meta.heroBadge}</span>
          </div>
          <h1 className="sidebar-hero-title">{meta.heroTitle}</h1>
          <p className="sidebar-hero-desc">{meta.heroDesc}</p>
        </div>

        {/* Feature Highlights Grid */}
        <div className="sidebar-highlights-list">
          {meta.highlights.map((h, i) => (
            <div className="sidebar-highlight-card" key={i}>
              <div className="highlight-icon-wrap">{h.icon}</div>
              <div className="highlight-content">
                <h4 className="highlight-title">{h.title}</h4>
                <p className="highlight-text">{h.text}</p>
              </div>
            </div>
          ))}
        </div>

        {/* System Architecture Ticker */}
        <div className="sidebar-system-status">
          <div className="status-header">
            <span className="status-indicator-dot online"></span>
            <strong>Active Architecture Controls</strong>
          </div>
          <div className="status-pills-row">
            <span className="status-pill">Argon2id Hashing</span>
            <span className="status-pill">SQLite Sessions</span>
            <span className="status-pill">AES-256-GCM</span>
            <span className="status-pill">Layer-2 Nitro</span>
            <span className="status-pill">IPFS Storage</span>
          </div>
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* 2. RIGHT COLUMN: Enterprise Authentication Card                           */}
      {/* ========================================================================= */}
      <section className="auth-form-container">
        <div className="auth-card-wrapper">
          {/* Logo / Brand Header */}
          <div className="auth-card-brand">
            <div className="brand-icon-emblem">
              <span className="brand-emblem-symbol">🛡️</span>
            </div>
            <div className="brand-text-block">
              <span className="brand-product-title">MedChain L2</span>
              <span className="brand-product-subtitle">Healthcare Security Framework</span>
            </div>
          </div>

          {/* Role Identity Banner */}
          <div className={`auth-role-identity-banner role-${role}`}>
            <div className="role-identity-icon-box">
              {isPatient ? '🧑‍⚕️' : isDoctor ? '🩺' : '🏥'}
            </div>
            <div className="role-identity-text">
              <h2 className="role-identity-name">{meta.title}</h2>
              <p className="role-identity-tagline">{meta.subtitle}</p>
            </div>
          </div>

          {/* Mode Switcher Tabs (Sign In / Register) */}
          {!registeredDoctorId && (
            <div className="auth-mode-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={currentMode === 'login' || currentMode === 'forgot'}
                className={`auth-mode-tab ${currentMode === 'login' || currentMode === 'forgot' ? 'active' : ''}`}
                onClick={() => handleModeChange('login')}
              >
                Sign In
              </button>

              {!isAdmin ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={currentMode === 'register'}
                  className={`auth-mode-tab ${currentMode === 'register' ? 'active' : ''}`}
                  onClick={() => handleModeChange('register')}
                >
                  Create {isDoctor ? 'Provider' : 'Patient'} Account
                </button>
              ) : (
                <div className="auth-tab-disabled-badge" title="Public registration disabled for administrator governance">
                  <span className="badge-lock-icon">🔒</span>
                  <span>Restricted Provisioning</span>
                </div>
              )}
            </div>
          )}

          {/* Alert Messages */}
          {error && (
            <div className="auth-message-alert error" role="alert">
              <span className="alert-symbol">⚠️</span>
              <span className="alert-text">{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="auth-message-alert success" role="alert">
              <span className="alert-symbol">✓</span>
              <span className="alert-text">{successMsg}</span>
            </div>
          )}

          {/* =================================================================== */}
          {/* POST-REGISTRATION CELEBRATION: DOCTOR ID PROMINENT DISPLAY         */}
          {/* =================================================================== */}
          {registeredDoctorId ? (
            <div className="doctor-id-celebration-card">
              <div className="celebration-badge">
                <span className="celebration-icon">🎉</span>
                <span>Provider Account Created Successfully</span>
              </div>

              <h3 className="celebration-headline">Your Official Doctor ID</h3>
              <p className="celebration-subhead">
                This unique identifier is required for patients to delegate healthcare access to your profile.
              </p>

              <div className="doctor-id-hero-display">
                <div className="doctor-id-token-code">{registeredDoctorId}</div>
                <button
                  type="button"
                  className="doctor-id-copy-action-btn"
                  onClick={handleCopyDoctorId}
                  aria-label="Copy Doctor ID to clipboard"
                >
                  {copiedDoctorId ? '✓ Copied!' : '📋 Copy ID'}
                </button>
              </div>

              <div className="celebration-instructions-box">
                <p>
                  <strong>How Patient Access Works:</strong> Patients enter your Doctor ID (<code>{registeredDoctorId}</code>) in their Patient Portal. Once authorized, their medical records will automatically appear in your Clinical Dashboard.
                </p>
              </div>

              <button
                type="button"
                className="auth-submit-btn primary"
                onClick={() => {
                  if (registeredUserObj) onAuthSuccess(registeredUserObj);
                }}
              >
                Proceed to Doctor Dashboard →
              </button>
            </div>
          ) : currentMode === 'login' ? (
            /* =================================================================== */
            /* SIGN IN FORM                                                        */
            /* =================================================================== */
            <form onSubmit={handleLogin} className="auth-interactive-form">
              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="login-email">
                  Email Address
                </label>
                <div className="auth-input-wrapper">
                  <span className="input-affix-icon">📧</span>
                  <input
                    id="login-email"
                    type="email"
                    required
                    className="auth-text-input"
                    placeholder={
                      isPatient
                        ? 'patient@medchain.local'
                        : isDoctor
                        ? 'doctor@hospital.org'
                        : 'admin@hospital.org'
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </div>
              </div>

              <div className="auth-input-group">
                <div className="label-with-aside">
                  <label className="auth-field-label" htmlFor="login-password">
                    Password
                  </label>
                  {!isAdmin ? (
                    <button
                      type="button"
                      className="auth-inline-action-btn"
                      onClick={() => handleModeChange('forgot')}
                    >
                      Forgot password?
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="auth-inline-action-btn"
                      onClick={() => handleModeChange('forgot')}
                    >
                      Recovery procedure?
                    </button>
                  )}
                </div>
                <div className="auth-input-wrapper">
                  <span className="input-affix-icon">🔒</span>
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    className="auth-text-input"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="input-visibility-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? '🙈' : '👁️'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="auth-submit-btn primary"
                disabled={loading}
              >
                {loading ? (
                  <span className="btn-loading-content">
                    <span className="btn-spinner"></span>
                    <span>Signing in with Argon2id...</span>
                  </span>
                ) : (
                  <span>Sign In to {meta.title}</span>
                )}
              </button>

              {/* Security Assurance Box */}
              <div className="auth-security-assurance-box">
                <span className="assurance-icon">🛡️</span>
                <span className="assurance-text">{meta.securityNotice}</span>
              </div>

              {/* Bottom Switcher */}
              {!isAdmin && (
                <div className="auth-card-footer-switch">
                  <span>Need an account?</span>{' '}
                  <button
                    type="button"
                    className="auth-switch-link"
                    onClick={() => handleModeChange('register')}
                  >
                    Create {isDoctor ? 'Doctor' : 'Patient'} Account →
                  </button>
                </div>
              )}
            </form>
          ) : currentMode === 'register' && !isAdmin ? (
            /* =================================================================== */
            /* REGISTRATION FORM (PATIENT & DOCTOR)                                */
            /* =================================================================== */
            <form onSubmit={handleRegister} className="auth-interactive-form">
              {import.meta.env.VITE_HOSTED === 'true' && <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="invitation">Academic registration code</label>
                <input id="invitation" type="password" autoComplete="off" required
                  className="auth-text-input" value={invite} onChange={e => setInvite(e.target.value)} />
                <small>Use fictional details only. Reviewers can use Reviewer Demo without a code.</small>
              </div>}
              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="reg-name">
                  {import.meta.env.VITE_HOSTED === 'true' ? 'Fictional name' : 'Full Legal Name'}
                </label>
                <div className="auth-input-wrapper">
                  <span className="input-affix-icon">👤</span>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    className="auth-text-input"
                    placeholder={isDoctor ? 'Dr. Sunita Rao' : 'Asha Sharma'}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                  />
                </div>
              </div>

              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="reg-email">
                  Email Address
                </label>
                <div className="auth-input-wrapper">
                  <span className="input-affix-icon">📧</span>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    className="auth-text-input"
                    placeholder={isDoctor ? 'doctor@hospital.org' : 'patient@medchain.local'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </div>
              </div>

              {/* Bound Role Chip (No Switching Allowed) */}
              <div className="auth-input-group">
                <label className="auth-field-label">Assigned Role</label>
                <div className="auth-locked-role-card">
                  <div className="locked-role-badge">
                    <span>{isDoctor ? '🩺 DOCTOR' : '👤 PATIENT'}</span>
                  </div>
                  <span className="locked-role-desc">
                    Role is permanently bound to {role.toUpperCase()} for this security portal.
                  </span>
                </div>
              </div>

              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="reg-password">
                  Password
                </label>
                <div className="auth-input-wrapper">
                  <span className="input-affix-icon">🔒</span>
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    className="auth-text-input"
                    placeholder="Create strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="input-visibility-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? '🙈' : '👁️'}
                  </button>
                </div>

                {/* Password Strength Meter */}
                {password && (
                  <div className="password-strength-widget">
                    <div className="strength-header">
                      <span className="strength-label-text">Password Strength:</span>
                      <span className={`strength-score-badge score-${passwordScore}`}>
                        {passwordStrengthLabel}
                      </span>
                    </div>
                    <div className="strength-meter-bar-track">
                      <div className={`strength-meter-fill fill-${passwordScore}`}></div>
                    </div>
                    <ul className="strength-requirements-checklist">
                      <li className={passwordCriteria.minLength ? 'valid' : 'invalid'}>
                        <span className="checklist-bullet">{passwordCriteria.minLength ? '✓' : '○'}</span>
                        <span>At least 8 characters</span>
                      </li>
                      <li className={passwordCriteria.hasUpper ? 'valid' : 'invalid'}>
                        <span className="checklist-bullet">{passwordCriteria.hasUpper ? '✓' : '○'}</span>
                        <span>At least 1 uppercase letter (A-Z)</span>
                      </li>
                      <li className={passwordCriteria.hasNumber ? 'valid' : 'invalid'}>
                        <span className="checklist-bullet">{passwordCriteria.hasNumber ? '✓' : '○'}</span>
                        <span>At least 1 number (0-9)</span>
                      </li>
                      <li className={passwordCriteria.hasSpecial ? 'valid' : 'invalid'}>
                        <span className="checklist-bullet">{passwordCriteria.hasSpecial ? '✓' : '○'}</span>
                        <span>At least 1 special character (!@#$%^&*)</span>
                      </li>
                    </ul>
                  </div>
                )}
              </div>

              <div className="auth-input-group">
                <label className="auth-field-label" htmlFor="reg-confirm-password">
                  Confirm Password
                </label>
                <div className="auth-input-wrapper">
                  <span className="input-affix-icon">🔒</span>
                  <input
                    id="reg-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    className="auth-text-input"
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="input-visibility-toggle"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? '🙈' : '👁️'}
                  </button>
                </div>
                {confirmPassword && password !== confirmPassword && (
                  <span className="field-validation-error">Passwords do not match.</span>
                )}
              </div>

              <button
                type="submit"
                className="auth-submit-btn primary"
                disabled={loading || (confirmPassword && password !== confirmPassword)}
              >
                {loading ? (
                  <span className="btn-loading-content">
                    <span className="btn-spinner"></span>
                    <span>Creating account with Argon2id...</span>
                  </span>
                ) : (
                  <span>Create {isDoctor ? 'Doctor' : 'Patient'} Account</span>
                )}
              </button>

              {/* Security Assurance Box */}
              <div className="auth-security-assurance-box">
                <span className="assurance-icon">🛡️</span>
                <span className="assurance-text">{meta.securityNotice}</span>
              </div>

              {/* Bottom Switcher */}
              <div className="auth-card-footer-switch">
                <span>Already registered?</span>{' '}
                <button
                  type="button"
                  className="auth-switch-link"
                  onClick={() => handleModeChange('login')}
                >
                  Sign In to Account →
                </button>
              </div>
            </form>
          ) : currentMode === 'forgot' && isAdmin ? (
            /* =================================================================== */
            /* ADMIN RESTRICTED RECOVERY NOTICE                                   */
            /* =================================================================== */
            <div className="admin-recovery-secure-notice">
              <div className="secure-notice-icon-box">🔐</div>
              <h3 className="secure-notice-headline">Administrative Recovery</h3>
              <p className="secure-notice-body">
                Administrator password recovery is restricted to the configured secure administrative recovery procedure.
              </p>
              <p className="secure-notice-subtext">
                Public self-service resets are disabled for governance compliance. Please contact hospital infrastructure administration to re-issue credentials.
              </p>
              <button
                type="button"
                className="auth-submit-btn secondary"
                onClick={() => handleModeChange('login')}
              >
                ← Back to Administrator Sign In
              </button>
            </div>
          ) : (
            /* =================================================================== */
            /* PATIENT & DOCTOR PASSWORD RESET FLOW                                */
            /* =================================================================== */
            <div className="auth-recovery-wrapper">
              {resetStep === 1 ? (
                <form onSubmit={handleRequestReset} className="auth-interactive-form">
                  <div className="auth-recovery-header">
                    <h3>Account Recovery</h3>
                    <p>Enter your registered email to request a single-use password reset token.</p>
                  </div>

                  <div className="auth-input-group">
                    <label className="auth-field-label" htmlFor="reset-email">Account Email</label>
                    <div className="auth-input-wrapper">
                      <span className="input-affix-icon">📧</span>
                      <input
                        id="reset-email"
                        type="email"
                        required
                        className="auth-text-input"
                        placeholder="name@healthcare.org"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <button type="submit" className="auth-submit-btn primary" disabled={loading}>
                    {loading ? 'Generating Token...' : 'Generate Reset Token'}
                  </button>

                  <button
                    type="button"
                    className="auth-submit-btn tertiary"
                    onClick={() => handleModeChange('login')}
                  >
                    Cancel and Return to Sign In
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmReset} className="auth-interactive-form">
                  <div className="auth-recovery-header">
                    <h3>Confirm New Password</h3>
                    <p>Paste the single-use reset token and choose a secure new password.</p>
                  </div>

                  <div className="auth-input-group">
                    <label className="auth-field-label" htmlFor="reset-token">Single-Use Token</label>
                    <div className="auth-input-wrapper">
                      <span className="input-affix-icon">🔑</span>
                      <input
                        id="reset-token"
                        type="text"
                        required
                        className="auth-text-input"
                        placeholder="Paste single-use token"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="auth-input-group">
                    <label className="auth-field-label" htmlFor="reset-new-password">New Password</label>
                    <div className="auth-input-wrapper">
                      <span className="input-affix-icon">🔒</span>
                      <input
                        id="reset-new-password"
                        type="password"
                        required
                        className="auth-text-input"
                        placeholder="Min 8 chars, uppercase, number & symbol"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  <button type="submit" className="auth-submit-btn primary" disabled={loading}>
                    {loading ? 'Updating Password...' : 'Save New Password'}
                  </button>

                  <button
                    type="button"
                    className="auth-submit-btn tertiary"
                    onClick={() => handleModeChange('login')}
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Card Subtle Security Footer */}
          <div className="auth-card-security-footer">
            <div className="footer-security-chips">
              <span className="footer-chip">🔒 Authenticated Session (Argon2id + SQLite)</span>
              <span className="footer-chip">🛡️ AES-256-GCM Records</span>
              <span className="footer-chip">⛓️ Blockchain Authorization</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default RoleAuthView;
