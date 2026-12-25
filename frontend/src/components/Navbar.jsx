import React from 'react';

const ROLE_PORTAL_LABELS = {
  citizen: 'Citizen Portal',
  officer: 'Officer Portal',
  admin: 'Admin Portal',
};

export function UrbanResolveLogo() {
  return (
    <div
      className="brand-logo"
      aria-hidden="true"
      style={{ background: 'var(--teal)' }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 21h18" />
        <path d="M5 21V7l7-4 7 4v14" />
        <path d="M9 21v-6h6v6" />
        <path d="M9 10h.01" />
        <path d="M15 10h.01" />
      </svg>
    </div>
  );
}

export default function Navbar({
  activeTab,
  onTabChange,
  user,
  onOpenSignIn,
  onOpenRegister,
  onLogout,
}) {
  const portalLabel = user?.role ? ROLE_PORTAL_LABELS[user.role] || 'Citizen Portal' : null;

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <div className="navbar-left">
          <button
            type="button"
            className="navbar-brand"
            onClick={() =>
              onTabChange(
                user
                  ? user.role === 'officer'
                    ? 'officer'
                    : user.role === 'admin'
                      ? 'admin'
                      : 'citizen'
                  : 'home'
              )
            }
          >
            <UrbanResolveLogo />
            <span className="brand-title">UrbanResolve AI</span>
          </button>
          {portalLabel && <span className="role-portal-badge">{portalLabel}</span>}
        </div>

        <div className="navbar-tabs">
          <a
            href="#home"
            className={`nav-tab-btn ${activeTab === 'home' ? 'active' : ''}`}
            style={{ textDecoration: 'none' }}
            onClick={() => onTabChange('home')}
          >
            Home
          </a>
          <a
            href="#how-it-works"
            className="nav-tab-btn"
            style={{ textDecoration: 'none' }}
            onClick={() => onTabChange('home')}
          >
            How It Works
          </a>
          <a
            href="#features"
            className="nav-tab-btn"
            style={{ textDecoration: 'none' }}
            onClick={() => onTabChange('home')}
          >
            Features
          </a>
          <a
            href="#about"
            className="nav-tab-btn"
            style={{ textDecoration: 'none' }}
            onClick={() => onTabChange('home')}
          >
            About
          </a>

          {user && (
            <button
              type="button"
              className="nav-tab-btn"
              onClick={() =>
                onTabChange(
                  user.role === 'officer'
                    ? 'officer'
                    : user.role === 'admin'
                      ? 'admin'
                      : 'citizen'
                )
              }
            >
              My Dashboard
            </button>
          )}
        </div>

        <div className="navbar-auth">
          {user ? (
            <div className="user-profile-badge">
              <div className="user-avatar">
                {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
              </div>
              <div className="user-details">
                <span className="user-name">{user.name}</span>
                <span className="user-role">{user.role || 'citizen'}</span>
              </div>
              <button
                type="button"
                className="btn-logout"
                onClick={onLogout}
                title="Log out of session"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <>
              <button type="button" className="btn-secondary" onClick={onOpenSignIn}>
                Sign In
              </button>
              <button type="button" className="btn-teal" onClick={onOpenRegister}>
                Register
              </button>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
