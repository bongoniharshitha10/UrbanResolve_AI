import React, { useState } from 'react';
import { registerUser, loginUser } from '../services/api';

export default function AuthModal({ isOpen, onClose, onAuthSuccess }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    role: 'citizen',
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
  };

  const handleTabSwitch = (newMode) => {
    setMode(newMode);
    setError(null);
    setSuccessMessage(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    // Basic frontend validations
    if (!formData.email.trim() || !formData.password.trim()) {
      setError('Please provide both email and password.');
      return;
    }

    if (mode === 'register') {
      if (!formData.name.trim()) {
        setError('Please enter your full name.');
        return;
      }
      if (formData.password.length < 6) {
        setError('Password must be at least 6 characters long.');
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

        // Register user
        await registerUser(payload);
        setSuccessMessage('Registration successful! Logging into UrbanResolve AI...');

        // Automatically log in with the new credentials
        const loginRes = await loginUser({
          email: formData.email.trim(),
          password: formData.password,
        });

        setTimeout(() => {
          onAuthSuccess(loginRes.user);
          onClose();
        }, 800);
      } else {
        // Log in
        const res = await loginUser({
          email: formData.email.trim(),
          password: formData.password,
        });

        onAuthSuccess(res.user);
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-container auth-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <span className="modal-icon">{mode === 'login' ? '🔐' : '📝'}</span>
            <h2>{mode === 'login' ? 'Sign In to UrbanResolve' : 'Create Account'}</h2>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ✕
          </button>
        </div>

        {/* Tab switcher */}
        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => handleTabSwitch('login')}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => handleTabSwitch('register')}
          >
            Register
          </button>
        </div>

        {/* Alerts */}
        {error && (
          <div className="auth-alert error">
            <span className="alert-icon">⚠️</span>
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div className="auth-alert success">
            <span className="alert-icon">✅</span>
            <span>{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === 'register' && (
            <div className="form-group">
              <label htmlFor="auth-name">Full Name *</label>
              <input
                id="auth-name"
                type="text"
                name="name"
                placeholder="e.g. Rahul Sharma"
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
              type="email"
              name="email"
              placeholder="citizen@example.com"
              value={formData.email}
              onChange={handleChange}
              disabled={isLoading}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="auth-password">Password *</label>
            <input
              id="auth-password"
              type="password"
              name="password"
              placeholder="••••••••"
              value={formData.password}
              onChange={handleChange}
              disabled={isLoading}
              required
            />
            {mode === 'register' && (
              <span className="form-hint">At least 6 characters</span>
            )}
          </div>

          {mode === 'register' && (
            <div className="form-group">
              <label htmlFor="auth-phone">Phone Number (Optional)</label>
              <input
                id="auth-phone"
                type="tel"
                name="phone"
                placeholder="+91 98765 43210"
                value={formData.phone}
                onChange={handleChange}
                disabled={isLoading}
              />
              <span className="form-hint">
                Public registration registers a <strong>Citizen</strong> account. Municipal Officer and Administrator accounts are provisioned administratively.
              </span>
            </div>
          )}

          <div className="auth-actions">
            <button
              type="submit"
              className="btn-primary auth-submit-btn"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <span className="spinner-small"></span>
                  {mode === 'login' ? 'Signing In...' : 'Registering...'}
                </>
              ) : mode === 'login' ? (
                'Sign In'
              ) : (
                'Register Citizen Account'
              )}
            </button>
          </div>
        </form>

        <div className="auth-footer">
          {mode === 'login' ? (
            <p>
              Don't have a citizen account?{' '}
              <button
                type="button"
                className="link-btn"
                onClick={() => handleTabSwitch('register')}
              >
                Register here
              </button>
            </p>
          ) : (
            <p>
              Already registered?{' '}
              <button
                type="button"
                className="link-btn"
                onClick={() => handleTabSwitch('login')}
              >
                Sign In
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
