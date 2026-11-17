import React, { useState, useEffect } from 'react';
import { getFieldStaffQueue, startComplaint } from '../services/api';
import ComplaintLifecycleTracker from './ComplaintLifecycleTracker';
import ResolveComplaintModal from './ResolveComplaintModal';

export default function FieldStaffDashboard({ user, onOpenAuth }) {
  const [tasks, setTasks] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  // In-flight action states
  const [startingId, setStartingId] = useState(null);
  const [resolvingComplaint, setResolvingComplaint] = useState(null);

  const isFieldStaff = user && user.role === 'field_staff';

  const loadTasks = async () => {
    if (!isFieldStaff) return;

    setIsLoading(true);
    setError(null);

    try {
      const data = await getFieldStaffQueue();
      setTasks(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || 'Failed to retrieve assigned tasks.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isFieldStaff) {
      loadTasks();
    }
  }, [user]);

  // Handle Start Work (Assigned -> In Progress)
  const handleStartWork = async (complaintId) => {
    setStartingId(complaintId);
    setActionFeedback(null);
    setError(null);

    try {
      const updated = await startComplaint(complaintId);
      setActionFeedback({
        type: 'success',
        message: `Task #${complaintId.slice(-6)} started. Status updated to "In Progress".`,
      });

      setTasks((prev) =>
        prev.map((t) => (t._id === complaintId ? updated : t))
      );
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err.message || 'Failed to start task.',
      });
    } finally {
      setStartingId(null);
    }
  };

  // Handle Resolve Callback (In Progress -> Resolved)
  const handleResolveSuccess = (updatedComplaint) => {
    setActionFeedback({
      type: 'success',
      message: `Task #${updatedComplaint._id.slice(-6)} marked as Resolved! Resolution recorded.`,
    });

    setTasks((prev) =>
      prev.map((t) => (t._id === updatedComplaint._id ? updatedComplaint : t))
    );
  };

  // Dynamic status counters
  const statusCounts = {
    total: tasks.length,
    assigned: tasks.filter((t) => t.status === 'Assigned').length,
    inProgress: tasks.filter((t) => t.status === 'In Progress').length,
    resolved: tasks.filter((t) => t.status === 'Resolved').length,
  };

  // Filtered task items
  const filteredTasks = tasks.filter((t) => {
    const matchesStatus =
      statusFilter === 'All' || t.status?.toLowerCase() === statusFilter.toLowerCase();
    const matchesSeverity =
      severityFilter === 'All' || t.severity?.toLowerCase() === severityFilter.toLowerCase();
    const matchesSearch =
      !searchQuery.trim() ||
      t.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t._id?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSeverity && matchesSearch;
  });

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  // Access Control Guard
  if (!isFieldStaff) {
    return (
      <div className="officer-restricted-view">
        <div className="card restricted-card">
          <div className="restricted-icon">🔒</div>
          <h2>Field Staff Access Required</h2>
          <p>
            The Field Staff Dashboard is restricted to authenticated municipal technicians and maintenance
            crews with the <strong>field_staff</strong> role.
          </p>
          <div className="restricted-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={onOpenAuth}
            >
              Sign In with Field Staff Credentials
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="field-staff-dashboard">
      {/* Header & Controls */}
      <div className="dashboard-welcome-bar">
        <div className="welcome-text">
          <div className="staff-badge-tag">Municipal Field Operations</div>
          <h2>Field Staff Assigned Tasks</h2>
          <p>
            Review assigned municipal work orders, initiate field remediation, and record verified resolutions.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn-secondary refresh-btn"
            onClick={loadTasks}
            disabled={isLoading}
            title="Refresh assigned tasks"
          >
            {isLoading ? <span className="spinner-small"></span> : '🔄 Refresh Tasks'}
          </button>
        </div>
      </div>

      {/* Action Toast / Feedback Banner */}
      {actionFeedback && (
        <div className={`auth-alert ${actionFeedback.type === 'success' ? 'success' : 'error'}`}>
          <span className="alert-icon">{actionFeedback.type === 'success' ? '✅' : '⚠️'}</span>
          <span>{actionFeedback.message}</span>
          <button
            type="button"
            className="search-clear-btn"
            style={{ marginLeft: 'auto' }}
            onClick={() => setActionFeedback(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* KPI Status Summary Cards */}
      <div className="status-kpi-grid staff-kpi-grid">
        <div
          className={`kpi-card total ${statusFilter === 'All' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('All')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Total Assigned</span>
            <span className="kpi-icon">📋</span>
          </div>
          <span className="kpi-count">{statusCounts.total}</span>
          <span className="kpi-hint">Your work orders</span>
        </div>

        <div
          className={`kpi-card assigned ${statusFilter === 'Assigned' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('Assigned')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Assigned</span>
            <span className="kpi-icon">🟣</span>
          </div>
          <span className="kpi-count">{statusCounts.assigned}</span>
          <span className="kpi-hint">Ready to start</span>
        </div>

        <div
          className={`kpi-card in-progress ${statusFilter === 'In Progress' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('In Progress')}
        >
          <div className="kpi-header">
            <span className="kpi-label">In Progress</span>
            <span className="kpi-icon">🟠</span>
          </div>
          <span className="kpi-count">{statusCounts.inProgress}</span>
          <span className="kpi-hint">Work in field</span>
        </div>

        <div
          className={`kpi-card resolved ${statusFilter === 'Resolved' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('Resolved')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Resolved</span>
            <span className="kpi-icon">🟢</span>
          </div>
          <span className="kpi-count">{statusCounts.resolved}</span>
          <span className="kpi-hint">Completed jobs</span>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="complaint-controls-bar">
        <div className="search-box">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Search your work orders by description, category, or ID..."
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
          <label htmlFor="staff-status-filter">Status:</label>
          <select
            id="staff-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Assigned ({tasks.length})</option>
            <option value="Assigned">Assigned ({statusCounts.assigned})</option>
            <option value="In Progress">In Progress ({statusCounts.inProgress})</option>
            <option value="Resolved">Resolved ({statusCounts.resolved})</option>
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="staff-severity-filter">Severity:</label>
          <select
            id="staff-severity-filter"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
          >
            <option value="All">All Severities</option>
            <option value="Low">Low Priority</option>
            <option value="Medium">Medium Priority</option>
            <option value="High">High Priority</option>
            <option value="Critical">Critical Priority</option>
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
            onClick={loadTasks}
          >
            Try Again
          </button>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="loading-card">
          <div className="loading-spinner-large"></div>
          <p>Retrieving your field work orders from database...</p>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && filteredTasks.length === 0 && (
        <div className="empty-complaints-card">
          <div className="empty-icon">👷</div>
          {tasks.length === 0 ? (
            <>
              <h3>No Assigned Tasks at Present</h3>
              <p>You have no pending civic remediation work orders assigned by the Municipal Officer.</p>
            </>
          ) : (
            <>
              <h3>No Matching Work Orders</h3>
              <p>
                No tasks match filter "<strong>{statusFilter}</strong>"{' '}
                {severityFilter !== 'All' ? `with severity "${severityFilter}"` : ''}{' '}
                {searchQuery ? `and query "${searchQuery}"` : ''}.
              </p>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setStatusFilter('All');
                  setSeverityFilter('All');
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

      {/* Tasks List */}
      {!isLoading && !error && filteredTasks.length > 0 && (
        <div className="complaints-list">
          {filteredTasks.map((item) => {
            const isExpanded = expandedId === item._id;
            const coords = item.location?.coordinates || [];
            const [lng, lat] = coords;
            const statusKey = (item.status || 'Assigned').toLowerCase().replace(/\s+/g, '-');
            const isStarting = startingId === item._id;

            return (
              <div key={item._id} className="complaint-card staff-card">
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
                    📅 Assigned: {item.assignedAt ? new Date(item.assignedAt).toLocaleString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }) : 'Recently'}
                  </div>
                </div>

                <div className="complaint-body">
                  <p className="complaint-description">{item.description}</p>

                  <div className="complaint-meta-grid">
                    <div className="meta-pill">
                      <span className="meta-icon">📍</span>
                      <span className="meta-text">
                        Location: {lng !== undefined ? Number(lng).toFixed(5) : 'N/A'},{' '}
                        {lat !== undefined ? Number(lat).toFixed(5) : 'N/A'}
                      </span>
                    </div>

                    <div className="meta-pill id-pill">
                      <span className="meta-icon">🆔</span>
                      <span className="meta-text">Task #{item._id.slice(-6)}</span>
                    </div>

                    {item.imageUrl && (
                      <a
                        href={item.imageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="meta-pill link-pill"
                      >
                        <span className="meta-icon">🖼️</span>
                        <span className="meta-text">View Citizen Photo</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* 5-Stage Visual Lifecycle Tracker */}
                <div className="tracker-wrapper">
                  <ComplaintLifecycleTracker status={item.status} complaint={item} />
                </div>

                {/* Field Staff Operational Actions Bar */}
                <div className="officer-actions-bar staff-actions-bar">
                  <div className="action-buttons-group">
                    {/* Start Work Action - ONLY for Assigned status */}
                    {item.status === 'Assigned' && (
                      <button
                        type="button"
                        className="btn-action btn-start-work"
                        onClick={() => handleStartWork(item._id)}
                        disabled={isStarting}
                      >
                        {isStarting ? (
                          <>
                            <span className="spinner-small"></span>
                            Starting...
                          </>
                        ) : (
                          '▶️ Start Field Work'
                        )}
                      </button>
                    )}

                    {/* Resolve Action - ONLY for In Progress status */}
                    {item.status === 'In Progress' && (
                      <button
                        type="button"
                        className="btn-action btn-resolve-work"
                        onClick={() => setResolvingComplaint(item)}
                      >
                        🏁 Complete &amp; Resolve
                      </button>
                    )}

                    {/* Resolved Status Indicator */}
                    {item.status === 'Resolved' && (
                      <div className="assigned-status-notice resolved-notice">
                        <span className="notice-dot green"></span>
                        <span>
                          Resolved on {new Date(item.resolvedAt || item.updatedAt).toLocaleDateString()}
                          {item.resolutionNote ? ` — "${item.resolutionNote.slice(0, 40)}..."` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="expand-details-btn"
                    onClick={() => toggleExpand(item._id)}
                  >
                    {isExpanded ? '▲ Hide Details' : '▼ View Full Audit & Notes'}
                  </button>
                </div>

                {/* Expandable Audit Log Details */}
                {isExpanded && (
                  <div className="complaint-audit-details">
                    <div className="audit-row">
                      <span className="audit-label">Full Task ID:</span>
                      <code>{item._id}</code>
                    </div>

                    <div className="audit-row">
                      <span className="audit-label">Assigned At:</span>
                      <span>{item.assignedAt ? new Date(item.assignedAt).toString() : 'N/A'}</span>
                    </div>

                    {item.resolvedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Resolved At:</span>
                        <span>{new Date(item.resolvedAt).toString()}</span>
                      </div>
                    )}

                    {item.resolutionNote && (
                      <div className="audit-row resolution-note">
                        <span className="audit-label">Your Remediation Note:</span>
                        <p>{item.resolutionNote}</p>
                      </div>
                    )}

                    {item.resolvedImageUrl && (
                      <div className="audit-row">
                        <span className="audit-label">Resolution Photo:</span>
                        <a
                          href={item.resolvedImageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="link-pill"
                        >
                          View Uploaded Proof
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

      {/* Resolve Complaint Modal */}
      <ResolveComplaintModal
        isOpen={Boolean(resolvingComplaint)}
        onClose={() => setResolvingComplaint(null)}
        complaint={resolvingComplaint}
        onResolveSuccess={handleResolveSuccess}
      />
    </div>
  );
}
