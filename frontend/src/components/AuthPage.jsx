import React, { useState, useEffect } from 'react';
import {
  registerUser,
  loginUser,
  verifyEmailOtp,
  resendVerificationOtp,
  clearAuthSession,
} from '../services/api';

const ACCOUNT_ROLES = [
  {
    role: 'citizen',
    icon: '🏘️',
    title: 'Citizen',
    description: 'Report civic issues, track status, and support community complaints.',
  },
  {
    role: 'officer',
    icon: '🛡️',
    title: 'Officer',
    description: 'Verify incidents, check Street View, assign field teams, and resolve tickets.',
  },
  {
    role: 'admin',
    icon: '⚙️',
    title: 'Admin',
    description: 'Monitor city-wide analytics, departments, and complaint records.',
  },
];

export default function AuthPage({
  initialMode = 'login',
  onAuthSuccess,
  onBackHome,
  onNotify,
}) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'register' | 'verify'
  const [selectedRole, setSelectedRole] = useState('citizen');
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
  });
  const [pendingEmail, setPendingEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [unverifiedLoginEmail, setUnverifiedLoginEmail] = useState(null);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
    if (unverifiedLoginEmail) setUnverifiedLoginEmail(null);
  };

  const switchMode = (newMode) => {
    setMode(newMode);
    setError(null);
    setSuccessMessage(null);
    setUnverifiedLoginEmail(null);
    if (newMode === 'register') {
      setSelectedRole('citizen');
    }
  };

  const enterVerificationStep = (email, cooldownSec = 60, infoMsg = null) => {
    setPendingEmail(email);
    setOtpCode('');
    setResendCooldown(cooldownSec);
    setError(null);
    setSuccessMessage(
      infoMsg ||
        `A 6-digit verification code has been sent to ${email}. Enter it below to verify your account.`
    );
    setMode('verify');
  };

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const cleanedOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanedOtp)) {
      const msg = 'Please enter the 6-digit numeric verification code.';
      setError(msg);
      if (onNotify) onNotify('error', msg);
      return;
    }

    setIsLoading(true);
    try {
      await verifyEmailOtp({
        email: pendingEmail,
        otp: cleanedOtp,
      });

      if (onNotify) {
        onNotify('success', 'Registration successful. Please sign in to continue.');
      }

      // Redirect to Sign In without auto-login; preserve citizen role and prefill email
      setMode('login');
      setSelectedRole('citizen');
      setFormData((prev) => ({
        ...prev,
        email: pendingEmail,
        password: '',
      }));
      setOtpCode('');
      setPendingEmail('');
      setSuccessMessage('Registration successful. Your email has been verified. Please sign in.');
    } catch (err) {
      const msg = err.message || 'Invalid or expired verification code.';
      setError(msg);
      if (onNotify) onNotify('error', msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading || !pendingEmail) return;
    setError(null);
    setIsLoading(true);
    try {
      const res = await resendVerificationOtp({ email: pendingEmail });
      const nextCooldown =
        typeof res?.resendCooldownSeconds === 'number' ? res.resendCooldownSeconds : 60;
      setResendCooldown(nextCooldown);
      setSuccessMessage(
        res?.message || `A new verification code has been sent to ${pendingEmail}.`
      );
      if (onNotify) {
        onNotify('success', 'Verification code resent. Please check your email.');
      }
    } catch (err) {
      if (typeof err?.data?.retryAfterSeconds === 'number') {
        setResendCooldown(err.data.retryAfterSeconds);
      }
      const msg = err.message || 'Failed to resend verification code.';
      setError(msg);
      if (onNotify) onNotify('error', msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setUnverifiedLoginEmail(null);

    if (!formData.email.trim() || !formData.password.trim()) {
      const msg = 'Please enter both your email address and password.';
      setError(msg);
      if (onNotify) onNotify('error', msg);
      return;
    }

    if (mode === 'register') {
      if (!formData.name.trim()) {
        const msg = 'Please enter your full name.';
        setError(msg);
        if (onNotify) onNotify('error', msg);
        return;
      }
      if (formData.password.length < 6) {
        const msg = 'Password must be at least 6 characters long.';
        setError(msg);
        if (onNotify) onNotify('error', msg);
        return;
      }
    }

    setIsLoading(true);
    try {
      if (mode === 'register') {
        const payload = {
          name: formData.name.trim(),
          email: formData.email.trim(),
          password: formData.password,
          role: 'citizen',
        };
        if (formData.phone.trim()) {
          payload.phone = formData.phone.trim();
        }
        const regRes = await registerUser(payload);
        const targetEmail = regRes?.email || formData.email.trim().toLowerCase();
        const cooldown =
          typeof regRes?.resendCooldownSeconds === 'number' ? regRes.resendCooldownSeconds : 60;
        enterVerificationStep(targetEmail, cooldown, regRes?.message);
      } else {
        const res = await loginUser({
          email: formData.email.trim(),
          password: formData.password,
        });
        const actualRole = res?.user?.role;
        // Security: never trust selectedRole alone; verify against backend-returned role
        if (!actualRole || actualRole !== selectedRole) {
          clearAuthSession();
          const msg = `Account role mismatch: this account is registered as "${actualRole || 'unknown'}", not "${selectedRole}". Please select the matching account type.`;
          setError(msg);
          if (onNotify) onNotify('error', msg);
          return;
        }
        onAuthSuccess(res.user);
      }
    } catch (err) {
      if (err?.data?.requiresVerification && err?.data?.email) {
        if (mode === 'register') {
          enterVerificationStep(err.data.email, 0, err.message);
          if (onNotify) onNotify('error', err.message);
          return;
        }
        setUnverifiedLoginEmail(err.data.email);
      }
      const msg = err.message || 'Authentication failed. Please check your credentials.';
      setError(msg);
      if (onNotify) onNotify('error', msg);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="auth-page-wrapper">
      <div className="auth-page-card">
        <div className="auth-page-top">
          <div>
            <h1 className="auth-page-title">
              {mode === 'login'
                ? 'Sign In to UrbanResolve AI'
                : mode === 'verify'
                  ? 'Verify Your Email Address'
                  : 'Create Citizen Account'}
            </h1>
            <p className="auth-page-subtitle">
              {mode === 'login'
                ? 'Select your account type and enter your credentials.'
                : mode === 'verify'
                  ? `Enter the 6-digit verification code sent to ${pendingEmail}.`
                  : 'Public registration is available for Citizen accounts with email verification.'}
            </p>
          </div>
          {onBackHome && (
            <button type="button" className="btn-back-home" onClick={onBackHome}>
              ← Back to Home
            </button>
          )}
        </div>

        {mode !== 'verify' && (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchMode('login')}
              disabled={isLoading}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchMode('register')}
              disabled={isLoading}
            >
              Register (Citizen)
            </button>
          </div>
        )}

        {mode === 'login' && (
          <div className="role-selector-section">
            <label className="role-selector-label">Select Account Type</label>
            <div className="role-selector-grid">
              {ACCOUNT_ROLES.map((item) => {
                const isSelected = selectedRole === item.role;
                return (
                  <button
                    key={item.role}
                    type="button"
                    className={`role-select-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedRole(item.role);
                      if (error) setError(null);
                    }}
                    disabled={isLoading}
                  >
                    <div className="role-select-icon">{item.icon}</div>
                    <div className="role-select-title">{item.title}</div>
                    <div className="role-select-desc">{item.description}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="auth-alert error">
            <span>{error}</span>
            {unverifiedLoginEmail && (
              <button
                type="button"
                className="expand-details-btn"
                style={{ marginLeft: '8px' }}
                onClick={() => enterVerificationStep(unverifiedLoginEmail, 0)}
              >
                Verify Email Now
              </button>
            )}
          </div>
        )}

        {successMessage && (
          <div className="auth-alert success">
            <span>{successMessage}</span>
          </div>
        )}

        {mode === 'verify' ? (
          <form onSubmit={handleVerifySubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="auth-otp">6-Digit Verification Code *</label>
              <input
                id="auth-otp"
                name="otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                className="otp-code-input"
                value={otpCode}
                onChange={(e) => {
                  setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError(null);
                }}
                disabled={isLoading}
                required
              />
            </div>

            <button type="submit" className="btn-teal auth-submit-btn" disabled={isLoading}>
              {isLoading ? (
                <>
                  <span className="spinner-small"></span>
                  <span>Verifying...</span>
                </>
              ) : (
                'Verify Email'
              )}
            </button>

            <div className="verify-actions-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={handleResendOtp}
                disabled={resendCooldown > 0 || isLoading}
              >
                {resendCooldown > 0
                  ? `Resend Code (${resendCooldown}s)`
                  : 'Resend Verification Code'}
              </button>
              <button
                type="button"
                className="expand-details-btn"
                onClick={() => switchMode('register')}
                disabled={isLoading}
              >
                Use a different email
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            {mode === 'register' && (
              <div className="form-group">
                <label htmlFor="auth-name">Full Name *</label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  placeholder="Enter your full name"
                  value={formData.name}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="auth-email">Email Address *</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                placeholder="name@example.com"
                value={formData.email}
                onChange={handleChange}
                disabled={isLoading}
                required
              />
            </div>

            {mode === 'register' && (
              <div className="form-group">
                <label htmlFor="auth-phone">Phone Number (Optional)</label>
                <input
                  id="auth-phone"
                  name="phone"
                  type="tel"
                  placeholder="e.g., 9876543210"
                  value={formData.phone}
                  onChange={handleChange}
                  disabled={isLoading}
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="auth-password">Password *</label>
              <div className="password-input-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={
                    mode === 'register' ? 'Minimum 6 characters' : 'Enter your password'
                  }
                  value={formData.password}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <button type="submit" className="btn-teal auth-submit-btn" disabled={isLoading}>
              {isLoading ? (
                <>
                  <span className="spinner-small"></span>
                  <span>{mode === 'login' ? 'Signing In...' : 'Sending Verification Code...'}</span>
                </>
              ) : mode === 'login' ? (
                `Sign In as ${selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1)}`
              ) : (
                'Register & Send Verification Code'
              )}
            </button>
          </form>
        )}

        <div className="auth-footer-switch">
          {mode === 'login' ? (
            <>
              <span>Need a citizen account?</span>
              <button
                type="button"
                className="expand-details-btn"
                onClick={() => switchMode('register')}
              >
                Register as Citizen
              </button>
            </>
          ) : (
            <>
              <span>Already have an account?</span>
              <button
                type="button"
                className="expand-details-btn"
                onClick={() => switchMode('login')}
              >
                Sign In
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
