import { useState } from 'react';
import { authLogin, authRegister, authRequestPasswordReset, authResetPassword } from '../api/backend';

function AuthModal({ isOpen, onClose, onAuthSuccess }) {
  const [tab, setTab] = useState('login'); // 'login' | 'register' | 'forgot'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Form states
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState('PATIENT');
  const [showPassword, setShowPassword] = useState(false);

  // Password reset states
  const [resetStep, setResetStep] = useState(1);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  if (!isOpen) return null;

  function resetState() {
    setError(null);
    setSuccessMsg(null);
    setPassword('');
    setConfirmPassword('');
    setResetToken('');
    setNewPassword('');
    setResetStep(1);
  }

  function handleSwitchTab(newTab) {
    resetState();
    setTab(newTab);
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await authLogin({ email, password });
      resetState();
      onAuthSuccess(result.user);
      onClose();
    } catch (err) {
      if (err.status === 423) {
        setError('⚠️ Account is temporarily locked due to 5 consecutive failed attempts. Please wait 15 minutes before trying again.');
      } else {
        setError(err.message || 'Invalid email or password.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      setLoading(false);
      return;
    }

    try {
      const user = await authRegister({ name, email, password, role });
      // Automatically log in after registration
      const loginResult = await authLogin({ email, password });
      resetState();
      onAuthSuccess(loginResult.user || user);
      onClose();
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestReset(e) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await authRequestPasswordReset({ email });
      setSuccessMsg(result.message || 'Password reset instructions generated.');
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
    setError(null);
    setLoading(true);

    try {
      await authResetPassword({ token: resetToken, newPassword });
      setSuccessMsg('Password has been reset successfully! You can now sign in.');
      setTimeout(() => {
        handleSwitchTab('login');
      }, 1500);
    } catch (err) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card auth-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="auth-brand-badge">
            <span>🛡️</span>
            <span>MedChain Identity</span>
          </div>
          <button className="modal-close-btn" onClick={onClose} aria-label="Close modal">
            ✕
          </button>
        </div>

        {tab !== 'forgot' && (
          <div className="auth-tabs">
            <button
              className={`auth-tab-btn ${tab === 'login' ? 'active' : ''}`}
              onClick={() => handleSwitchTab('login')}
            >
              Sign In
            </button>
            <button
              className={`auth-tab-btn ${tab === 'register' ? 'active' : ''}`}
              onClick={() => handleSwitchTab('register')}
            >
              Create Account
            </button>
          </div>
        )}

        {error && <div className="auth-alert auth-alert-error">{error}</div>}
        {successMsg && <div className="auth-alert auth-alert-success">{successMsg}</div>}

        {/* --- SIGN IN TAB --- */}
        {tab === 'login' && (
          <form onSubmit={handleLogin} className="auth-form">
            <div className="form-group">
              <label>Email Address</label>
              <input
                type="email"
                required
                placeholder="patient@medchain.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>

            <div className="form-group">
              <div className="label-with-action">
                <label>Password</label>
                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={() => handleSwitchTab('forgot')}
                >
                  Forgot password?
                </button>
              </div>
              <div className="password-input-wrap">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? '🙈' : '👁️'}
                </button>
              </div>
            </div>

            <button type="submit" className="btn btn-primary auth-submit-btn" disabled={loading}>
              {loading ? 'Authenticating with Argon2id...' : 'Sign In'}
            </button>
          </form>
        )}

        {/* --- REGISTER TAB --- */}
        {tab === 'register' && (
          <form onSubmit={handleRegister} className="auth-form">
            <div className="form-group">
              <label>Full Name</label>
              <input
                type="text"
                required
                placeholder="Dr. Rajesh Patel or Asha Rao"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label>Email Address</label>
              <input
                type="email"
                required
                placeholder="name@healthcare.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>

            <div className="form-group">
              <label>Account Role</label>
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="PATIENT">👤 Patient (Self-Sovereign Healthcare)</option>
                <option value="DOCTOR">🩺 Doctor / Healthcare Provider</option>
              </select>
              <span className="form-hint">
                🔒 Hospital Administrator accounts require administrative provisioning.
              </span>
            </div>

            <div className="form-group">
              <label>Password (Argon2id Protected)</label>
              <div className="password-input-wrap">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="At least 8 chars with uppercase, number & symbol"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? '🙈' : '👁️'}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label>Confirm Password</label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Repeat password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>

            <button type="submit" className="btn btn-primary auth-submit-btn" disabled={loading}>
              {loading ? 'Creating Account...' : 'Create Account'}
            </button>
          </form>
        )}

        {/* --- FORGOT PASSWORD TAB --- */}
        {tab === 'forgot' && (
          <div className="auth-form">
            <h4 style={{ margin: '0 0 1rem 0' }}>Reset Your Password</h4>
            {resetStep === 1 ? (
              <form onSubmit={handleRequestReset}>
                <p className="form-hint" style={{ marginBottom: '1rem' }}>
                  Enter your registered account email to generate a single-use password reset token.
                </p>
                <div className="form-group">
                  <label>Email Address</label>
                  <input
                    type="email"
                    required
                    placeholder="user@medchain.local"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary auth-submit-btn" disabled={loading}>
                  {loading ? 'Generating Token...' : 'Generate Reset Token'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%', marginTop: '0.75rem' }}
                  onClick={() => handleSwitchTab('login')}
                >
                  Back to Sign In
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset}>
                <div className="form-group">
                  <label>Reset Token</label>
                  <input
                    type="text"
                    required
                    placeholder="Paste single-use token"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>New Password</label>
                  <input
                    type="password"
                    required
                    placeholder="At least 8 chars with uppercase, number & symbol"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary auth-submit-btn" disabled={loading}>
                  {loading ? 'Updating Password...' : 'Save New Password'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%', marginTop: '0.75rem' }}
                  onClick={() => handleSwitchTab('login')}
                >
                  Cancel
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default AuthModal;
