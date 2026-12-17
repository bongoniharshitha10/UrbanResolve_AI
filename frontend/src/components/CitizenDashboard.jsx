import React, { useState, useEffect } from 'react';
import { getMyComplaints } from '../services/api';
import ComplaintLifecycleTracker from './ComplaintLifecycleTracker';
import ComplaintPhotoThumbnail from './ComplaintPhotoThumbnail';

export default function CitizenDashboard({
  user,
  onOpenAuth,
  onOpenReport,
  refreshTrigger,
}) {
  const [complaints, setComplaints] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  // Load complaints from backend
  const loadComplaints = async () => {
    if (!user) {
      setComplaints([]);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const data = await getMyComplaints();
      setComplaints(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || 'Failed to load your complaints.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadComplaints();
  }, [user, refreshTrigger]);

  // Compute status counts dynamically from actual complaints
  const statusCounts = {
    total: complaints.length,
    reported: complaints.filter((c) => c.status === 'Reported').length,
    verified: complaints.filter((c) => c.status === 'Verified').length,
    assigned: complaints.filter((c) => c.status === 'Assigned').length,
    inProgress: complaints.filter((c) => c.status === 'In Progress').length,
    resolved: complaints.filter((c) => c.status === 'Resolved').length,
  };

  // Filter & Search logic
  const filteredComplaints = complaints.filter((c) => {
    const matchesStatus =
      filterStatus === 'All' || c.status?.toLowerCase() === filterStatus.toLowerCase();
    const matchesSearch =
      !searchQuery.trim() ||
      c.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c._id?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  // If user is not logged in, show introductory portal banner
  if (!user) {
    return (
      <div className="portal-unauth-view">
        <div className="hero-card">
          <div className="hero-badge">Smart Municipal Governance</div>
          <h1 className="hero-title">UrbanResolve AI Citizen Portal</h1>
          <p className="hero-desc">
            Empowering citizens to report civic grievances, track end-to-end municipal resolutions in real-time,
            and monitor smart city workflows with automated duplicate protection.
          </p>

          <div className="hero-features-grid">
            <div className="hero-feature-item">
              <span className="feat-icon">📍</span>
              <h3>Geo-Referenced Reports</h3>
              <p>Precise latitude and longitude mapping with automated 100m duplicate radius detection.</p>
            </div>
            <div className="hero-feature-item">
              <span className="feat-icon">🔄</span>
              <h3>Live Lifecycle Tracking</h3>
              <p>Transparent 5-stage workflow from officer audit to field staff dispatch and completion.</p>
            </div>
            <div className="hero-feature-item">
              <span className="feat-icon">🛡️</span>
              <h3>Role-Based Security</h3>
              <p>Private citizen portal secured by JWT authentication with strict data privacy.</p>
            </div>
          </div>

          <div className="hero-actions">
            <button
              type="button"
              className="btn-primary hero-btn"
              onClick={onOpenAuth}
            >
              Sign In or Register as Citizen
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="citizen-dashboard">
      {/* Welcome & Action Bar */}
      <div className="dashboard-welcome-bar">
        <div className="welcome-text">
          <h2>Welcome, {user.name} 👋</h2>
          <p>
            Track your submitted municipal complaints or report a new civic issue in your ward.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn-secondary refresh-btn"
            onClick={loadComplaints}
            disabled={isLoading}
            title="Refresh complaints from backend"
          >
            {isLoading ? <span className="spinner-small"></span> : '🔄 Refresh'}
          </button>
          <button
            type="button"
            className="btn-primary report-btn"
            onClick={onOpenReport}
          >
            ➕ Report Civic Issue
          </button>
        </div>
      </div>

      {/* KPI Status Summary Cards */}
      <div className="status-kpi-grid">
        <div
          className={`kpi-card total ${filterStatus === 'All' ? 'active-filter' : ''}`}
          onClick={() => setFilterStatus('All')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Total Filed</span>
            <span className="kpi-icon">📁</span>
          </div>
          <span className="kpi-count">{statusCounts.total}</span>
          <span className="kpi-hint">All civic tickets</span>
        </div>

        <div
          className={`kpi-card reported ${filterStatus === 'Reported' ? 'active-filter' : ''}`}
          onClick={() => setFilterStatus('Reported')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Reported</span>
            <span className="kpi-icon">🟡</span>
          </div>
          <span className="kpi-count">{statusCounts.reported}</span>
          <span className="kpi-hint">Awaiting audit</span>
        </div>

        <div
          className={`kpi-card verified ${filterStatus === 'Verified' ? 'active-filter' : ''}`}
          onClick={() => setFilterStatus('Verified')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Verified</span>
            <span className="kpi-icon">🔵</span>
          </div>
          <span className="kpi-count">{statusCounts.verified}</span>
          <span className="kpi-hint">Officer approved</span>
        </div>

        <div
          className={`kpi-card assigned ${filterStatus === 'Assigned' ? 'active-filter' : ''}`}
          onClick={() => setFilterStatus('Assigned')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Assigned</span>
            <span className="kpi-icon">🟣</span>
          </div>
          <span className="kpi-count">{statusCounts.assigned}</span>
          <span className="kpi-hint">Staff allocated</span>
        </div>

        <div
          className={`kpi-card in-progress ${filterStatus === 'In Progress' ? 'active-filter' : ''}`}
          onClick={() => setFilterStatus('In Progress')}
        >
          <div className="kpi-header">
            <span className="kpi-label">In Progress</span>
            <span className="kpi-icon">🟠</span>
          </div>
          <span className="kpi-count">{statusCounts.inProgress}</span>
          <span className="kpi-hint">Work in field</span>
        </div>

        <div
          className={`kpi-card resolved ${filterStatus === 'Resolved' ? 'active-filter' : ''}`}
          onClick={() => setFilterStatus('Resolved')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Resolved</span>
            <span className="kpi-icon">🟢</span>
          </div>
          <span className="kpi-count">{statusCounts.resolved}</span>
          <span className="kpi-hint">Closed &amp; solved</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="complaint-controls-bar">
        <div className="search-box">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Search by description, category, or ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setSearchQuery('')}
            >
              ✕
            </button>
          )}
        </div>

        <div className="filter-group">
          <label htmlFor="filter-status-select">Status Filter:</label>
          <select
            id="filter-status-select"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="All">All Statuses ({complaints.length})</option>
            <option value="Reported">Reported ({statusCounts.reported})</option>
            <option value="Verified">Verified ({statusCounts.verified})</option>
            <option value="Assigned">Assigned ({statusCounts.assigned})</option>
            <option value="In Progress">In Progress ({statusCounts.inProgress})</option>
            <option value="Resolved">Resolved ({statusCounts.resolved})</option>
          </select>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="auth-alert error">
          <span className="alert-icon">⚠️</span>
          <span>{error}</span>
          <button
            type="button"
            className="link-btn"
            style={{ marginLeft: 'auto' }}
            onClick={loadComplaints}
          >
            Try Again
          </button>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="loading-card">
          <div className="loading-spinner-large"></div>
          <p>Retrieving your complaints from UrbanResolve database...</p>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && filteredComplaints.length === 0 && (
        <div className="empty-complaints-card">
          <div className="empty-icon">📭</div>
          {complaints.length === 0 ? (
            <>
              <h3>No Civic Issues Reported Yet</h3>
              <p>
                You haven't filed any complaints with your municipal zone. Notice a pothole,
                garbage dump, or broken streetlight? Report it directly to initiate municipal dispatch.
              </p>
              <button
                type="button"
                className="btn-primary"
                onClick={onOpenReport}
                style={{ marginTop: '16px' }}
              >
                ➕ Report Your First Issue
              </button>
            </>
          ) : (
            <>
              <h3>No Matching Complaints Found</h3>
              <p>
                No complaints match the filter "<strong>{filterStatus}</strong>"{' '}
                {searchQuery ? `and query "${searchQuery}"` : ''}.
              </p>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setFilterStatus('All');
                  setSearchQuery('');
                }}
                style={{ marginTop: '14px' }}
              >
                Reset Filters
              </button>
            </>
          )}
        </div>
      )}

      {/* Complaints List */}
      {!isLoading && !error && filteredComplaints.length > 0 && (
        <div className="complaints-list">
          {filteredComplaints.map((item) => {
            const isExpanded = expandedId === item._id;
            const coords = item.location?.coordinates || [];
            const [lng, lat] = coords;
            const statusKey = (item.status || 'Reported').toLowerCase().replace(/\s+/g, '-');

            return (
              <div key={item._id} className="complaint-card">
                <div className="complaint-header">
                  <div className="complaint-title-meta">
                    <span className="category-pill">{item.category || 'General Civic'}</span>
                    {item.severity && (
                      <span className={`severity-pill severity-${item.severity.toLowerCase()}`}>
                        {item.severity} Priority
                      </span>
                    )}
                    <span className={`status-pill status-${statusKey}`}>
                      {item.status}
                    </span>
                  </div>

                  <div className="complaint-date">
                    📅 {new Date(item.createdAt).toLocaleString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>

                <div className="complaint-body">
                  <p className="complaint-description">{item.description}</p>

                  <div className="complaint-meta-grid">
                    <div className="meta-pill">
                      <span className="meta-icon">📍</span>
                      <span className="meta-text">
                        Coordinates: {lng !== undefined ? Number(lng).toFixed(5) : 'N/A'},{' '}
                        {lat !== undefined ? Number(lat).toFixed(5) : 'N/A'}
                      </span>
                    </div>

                    {item.imageUrl && (
                      <a
                        href={item.imageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="meta-pill link-pill"
                      >
                        <span className="meta-icon">🖼️</span>
                        <span className="meta-text">View Attached Photo</span>
                      </a>
                    )}

                    <div className="meta-pill id-pill">
                      <span className="meta-icon">🆔</span>
                      <span className="meta-text">#{item._id.slice(-6)}</span>
                    </div>
                  </div>

                  {item.imageUrl && (
                    <ComplaintPhotoThumbnail
                      imageUrl={item.imageUrl}
                      alt={`Photograph for ${item.category || 'civic'} complaint`}
                    />
                  )}
                </div>

                {/* 5-Stage Visual Lifecycle Tracker */}
                <div className="tracker-wrapper">
                  <ComplaintLifecycleTracker status={item.status} complaint={item} />
                </div>

                {/* Expandable audit details */}
                <div className="complaint-footer">
                  <button
                    type="button"
                    className="expand-details-btn"
                    onClick={() => toggleExpand(item._id)}
                  >
                    {isExpanded ? '▲ Hide Audit Details' : '▼ View Audit & Staff Details'}
                  </button>
                </div>

                {isExpanded && (
                  <div className="complaint-audit-details">
                    <div className="audit-row">
                      <span className="audit-label">Full Record ID:</span>
                      <code>{item._id}</code>
                    </div>

                    <div className="audit-row">
                      <span className="audit-label">Created At:</span>
                      <span>{new Date(item.createdAt).toString()}</span>
                    </div>

                    {item.verifiedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Verified At:</span>
                        <span>{new Date(item.verifiedAt).toString()}</span>
                      </div>
                    )}

                    {item.assignedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Assigned At:</span>
                        <span>
                          {new Date(item.assignedAt).toString()}
                          {item.assignedTeamName ? ` — Team: ${item.assignedTeamName}` : ''}
                        </span>
                      </div>
                    )}

                    {item.startedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Work Started At:</span>
                        <span>{new Date(item.startedAt).toString()}</span>
                      </div>
                    )}

                    {item.resolvedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Resolved At:</span>
                        <span>{new Date(item.resolvedAt).toString()}</span>
                      </div>
                    )}

                    {item.resolutionNote && (
                      <div className="audit-row resolution-note">
                        <span className="audit-label">Field Staff Resolution Note:</span>
                        <p>{item.resolutionNote}</p>
                      </div>
                    )}

                    {item.resolvedImageUrl && (
                      <div className="audit-row">
                        <span className="audit-label">Resolution Proof:</span>
                        <a
                          href={item.resolvedImageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="link-pill"
                        >
                          View Resolution Photo
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
