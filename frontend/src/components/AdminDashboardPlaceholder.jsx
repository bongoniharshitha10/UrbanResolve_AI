import React from 'react';

export default function AdminDashboardPlaceholder({ user, onOpenAuth }) {
  const isAdmin = user && user.role === 'admin';

  if (!isAdmin) {
    return (
      <div className="officer-restricted-view">
        <div className="card restricted-card">
          <div className="restricted-icon">🔒</div>
          <h2>Administrator Access Required</h2>
          <p>
            The Administrator Portal is restricted to authenticated users with the{' '}
            <strong>admin</strong> role.
          </p>
          <div className="restricted-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={onOpenAuth}
            >
              Sign In as Administrator
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="officer-dashboard">
      <div className="dashboard-welcome-bar">
        <div className="welcome-text">
          <div className="admin-badge-tag">Administrator Control Center</div>
          <h2>Administrator Dashboard (Coming Soon)</h2>
          <p>
            Signed in as <strong>{user.name}</strong> ({user.email}). Role routing is active for
            the <strong>admin</strong> role.
          </p>
        </div>
      </div>

      <div className="card">
        <h3>Planned Administration Capabilities</h3>
        <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          Full Administrator management tools are scheduled for a later phase and are not yet active:
        </p>
        <ul style={{ color: 'var(--text-secondary)', lineHeight: 1.8 }}>
          <li>Citizen and Municipal Officer account management</li>
          <li>Municipal department, ward, and zone configuration</li>
          <li>City-wide complaint oversight and performance analytics</li>
        </ul>
      </div>
    </div>
  );
}
