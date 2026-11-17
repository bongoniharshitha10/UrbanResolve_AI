import React from 'react';

export default function Navbar({ activeTab, onTabChange, user, onOpenAuth, onLogout }) {
  return (
    <nav className="navbar">
      <div className="navbar-container">
        <div className="navbar-brand" onClick={() => onTabChange('citizen')}>
          <div className="brand-logo">🏛️</div>
          <div className="brand-text">
            <span className="brand-title">UrbanResolve AI</span>
            <span className="brand-tag">Smart Municipal Portal</span>
          </div>
        </div>

        <div className="navbar-tabs">
          <button
            type="button"
            className={`nav-tab-btn ${activeTab === 'citizen' ? 'active' : ''}`}
            onClick={() => onTabChange('citizen')}
          >
            <span className="tab-icon">📋</span>
            <span>Citizen Portal</span>
          </button>

          {user && user.role === 'officer' && (
            <button
              type="button"
              className={`nav-tab-btn officer-tab ${activeTab === 'officer' ? 'active' : ''}`}
              onClick={() => onTabChange('officer')}
            >
              <span className="tab-icon">🛡️</span>
              <span>Officer Dashboard</span>
            </button>
          )}

          {user && user.role === 'field_staff' && (
            <button
              type="button"
              className={`nav-tab-btn staff-tab ${activeTab === 'field_staff' ? 'active' : ''}`}
              onClick={() => onTabChange('field_staff')}
            >
              <span className="tab-icon">👷</span>
              <span>Field Staff Tasks</span>
            </button>
          )}

          <button
            type="button"
            className={`nav-tab-btn ${activeTab === 'ai-demo' ? 'active' : ''}`}
            onClick={() => onTabChange('ai-demo')}
          >
            <span className="tab-icon">🔍</span>
            <span>AI Detection Demo</span>
          </button>
        </div>

        <div className="navbar-auth">
          {user ? (
            <div className="user-profile-badge">
              <div className="user-avatar">
                {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
              </div>
              <div className="user-details">
                <span className="user-name">{user.name}</span>
                <span className="user-role">{user.role || 'Citizen'}</span>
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
            <button
              type="button"
              className="btn-signin"
              onClick={onOpenAuth}
            >
              Sign In / Register
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}
