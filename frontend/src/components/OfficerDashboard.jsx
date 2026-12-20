import React, { useState, useEffect } from 'react';
import {
  getOfficerQueue,
  verifyComplaint,
  startComplaint,
  checkComplaintStreetView,
  fetchOfficerStreetViewImageUrl,
} from '../services/api';
import ComplaintLifecycleTracker from './ComplaintLifecycleTracker';
import ComplaintPhotoThumbnail from './ComplaintPhotoThumbnail';
import ComplaintAiInsights from './ComplaintAiInsights';
import AssignStaffModal from './AssignStaffModal';
import ResolveComplaintModal from './ResolveComplaintModal';

export default function OfficerDashboard({ user, onOpenAuth }) {
  const [queue, setQueue] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  // Verification, Assignment, Start Work & Resolution states
  const [verifyingId, setVerifyingId] = useState(null);
  const [startingId, setStartingId] = useState(null);
  const [assigningComplaint, setAssigningComplaint] = useState(null);
  const [resolvingComplaint, setResolvingComplaint] = useState(null);
  const [streetViewById, setStreetViewById] = useState({});
  const [streetViewLoadingId, setStreetViewLoadingId] = useState(null);

  const isOfficer = user && user.role === 'officer';

  // Load municipal complaint queue from backend
  const loadQueue = async () => {
    if (!isOfficer) return;

    setIsLoading(true);
    setError(null);

    try {
      const data = await getOfficerQueue();
      setQueue(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || 'Failed to retrieve municipal complaint queue.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOfficer) {
      loadQueue();
    }
  }, [user]);

  useEffect(() => {
    return () => {
      Object.values(streetViewById).forEach((entry) => {
        if (entry?.imageObjectUrl) {
          URL.revokeObjectURL(entry.imageObjectUrl);
        }
      });
    };
  }, [streetViewById]);

  const handleCheckStreetView = async (complaintId) => {
    setStreetViewLoadingId(complaintId);
    try {
      const meta = await checkComplaintStreetView(complaintId);
      let imageObjectUrl = null;
      let imageError = null;
      if (meta?.available && meta?.officerImageProxyUrl) {
        try {
          imageObjectUrl = await fetchOfficerStreetViewImageUrl(meta.officerImageProxyUrl);
        } catch (imgErr) {
          imageError = imgErr.message || 'Unable to load Street View preview image.';
        }
      }
      setStreetViewById((prev) => {
        if (prev[complaintId]?.imageObjectUrl) {
          URL.revokeObjectURL(prev[complaintId].imageObjectUrl);
        }
        return {
          ...prev,
          [complaintId]: {
            ...meta,
            imageObjectUrl,
            imageError,
          },
        };
      });
    } catch (err) {
      setStreetViewById((prev) => ({
        ...prev,
        [complaintId]: {
          status: 'error',
          available: false,
          error: err.message || 'Unable to check Street View availability.',
        },
      }));
    } finally {
      setStreetViewLoadingId(null);
    }
  };

  // Handle Verify Action (Reported -> Verified)
  const handleVerify = async (complaintId) => {
    setVerifyingId(complaintId);
    setActionFeedback(null);
    setError(null);

    try {
      const updated = await verifyComplaint(complaintId);
      setActionFeedback({
        type: 'success',
        message: `Complaint #${complaintId.slice(-6)} verified successfully by Officer. Status updated to Verified.`,
      });

      // Update state with verified complaint
      setQueue((prev) =>
        prev.map((c) => (c._id === complaintId ? updated : c))
      );
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err.message || 'Failed to verify complaint.',
      });
    } finally {
      setVerifyingId(null);
    }
  };

  // Handle Assign Success Callback (Verified -> Assigned)
  const handleAssignSuccess = (updatedComplaint) => {
    const teamLabel = updatedComplaint.assignedTeamName || 'Municipal Field Team';
    setActionFeedback({
      type: 'success',
      message: `Complaint #${updatedComplaint._id.slice(-6)} assigned to ${teamLabel}. Status updated to Assigned.`,
    });

    setQueue((prev) =>
      prev.map((c) => (c._id === updatedComplaint._id ? updatedComplaint : c))
    );
  };

  // Handle Start Work Action (Assigned -> In Progress)
  const handleStartWork = async (complaintId) => {
    setStartingId(complaintId);
    setActionFeedback(null);
    setError(null);

    try {
      const updated = await startComplaint(complaintId);
      setActionFeedback({
        type: 'success',
        message: `Complaint #${complaintId.slice(-6)} moved to In Progress.`,
      });

      setQueue((prev) =>
        prev.map((c) => (c._id === complaintId ? updated : c))
      );
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err.message || 'Failed to start field work.',
      });
    } finally {
      setStartingId(null);
    }
  };

  // Handle Resolve Success Callback (In Progress -> Resolved)
  const handleResolveSuccess = (updatedComplaint) => {
    setActionFeedback({
      type: 'success',
      message: `Complaint #${updatedComplaint._id.slice(-6)} confirmed Resolved by Officer.`,
    });

    setQueue((prev) =>
      prev.map((c) => (c._id === updatedComplaint._id ? updatedComplaint : c))
    );
  };

  // Dynamic status counters
  const statusCounts = {
    total: queue.length,
    reported: queue.filter((c) => c.status === 'Reported').length,
    verified: queue.filter((c) => c.status === 'Verified').length,
    assigned: queue.filter((c) => c.status === 'Assigned').length,
    inProgress: queue.filter((c) => c.status === 'In Progress').length,
    resolved: queue.filter((c) => c.status === 'Resolved').length,
  };

  // Filtered queue items
  const filteredQueue = queue.filter((c) => {
    const matchesStatus =
      statusFilter === 'All' || c.status?.toLowerCase() === statusFilter.toLowerCase();
    const matchesSeverity =
      severityFilter === 'All' || c.severity?.toLowerCase() === severityFilter.toLowerCase();
    const matchesSearch =
      !searchQuery.trim() ||
      c.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c._id?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSeverity && matchesSearch;
  });

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  // Access Control Warning
  if (!isOfficer) {
    return (
      <div className="officer-restricted-view">
        <div className="card restricted-card">
          <div className="restricted-icon">🔒</div>
          <h2>Municipal Officer Access Required</h2>
          <p>
            The Officer Dashboard provides city-wide grievance audit, verification, and field staff dispatch
            privileges. This view is restricted to authenticated users with the <strong>officer</strong> role.
          </p>
          <div className="restricted-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={onOpenAuth}
            >
              Sign In as Municipal Officer
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="officer-dashboard">
      {/* Officer Header & Controls */}
      <div className="dashboard-welcome-bar">
        <div className="welcome-text">
          <div className="officer-badge-tag">Municipal Officer Control Center</div>
          <h2>Municipal Grievance Queue</h2>
          <p>
            Audit reported civic incidents, verify complaints, dispatch municipal field teams, monitor work progress, and confirm resolution.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn-secondary refresh-btn"
            onClick={loadQueue}
            disabled={isLoading}
            title="Refresh queue from backend"
          >
            {isLoading ? <span className="spinner-small"></span> : '🔄 Refresh Queue'}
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
      <div className="status-kpi-grid">
        <div
          className={`kpi-card total ${statusFilter === 'All' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('All')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Total Queue</span>
            <span className="kpi-icon">📁</span>
          </div>
          <span className="kpi-count">{statusCounts.total}</span>
          <span className="kpi-hint">All municipal tickets</span>
        </div>

        <div
          className={`kpi-card reported ${statusFilter === 'Reported' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('Reported')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Reported</span>
            <span className="kpi-icon">🟡</span>
          </div>
          <span className="kpi-count">{statusCounts.reported}</span>
          <span className="kpi-hint">Needs verification</span>
        </div>

        <div
          className={`kpi-card verified ${statusFilter === 'Verified' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter('Verified')}
        >
          <div className="kpi-header">
            <span className="kpi-label">Verified</span>
            <span className="kpi-icon">🔵</span>
          </div>
          <span className="kpi-count">{statusCounts.verified}</span>
          <span className="kpi-hint">Ready for assignment</span>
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
          <span className="kpi-hint">Dispatched to staff</span>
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
          <span className="kpi-hint">Staff at site</span>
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
          <span className="kpi-hint">Closed tickets</span>
        </div>
      </div>

      {/* Controls Bar (Search & Multi-Filters) */}
      <div className="complaint-controls-bar">
        <div className="search-box">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Search queue by description, category, or ID..."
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
          <label htmlFor="officer-status-filter">Status:</label>
          <select
            id="officer-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses ({queue.length})</option>
            <option value="Reported">Reported ({statusCounts.reported})</option>
            <option value="Verified">Verified ({statusCounts.verified})</option>
            <option value="Assigned">Assigned ({statusCounts.assigned})</option>
            <option value="In Progress">In Progress ({statusCounts.inProgress})</option>
            <option value="Resolved">Resolved ({statusCounts.resolved})</option>
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="officer-severity-filter">Severity:</label>
          <select
            id="officer-severity-filter"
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
            onClick={loadQueue}
          >
            Try Again
          </button>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="loading-card">
          <div className="loading-spinner-large"></div>
          <p>Retrieving municipal complaints queue from database...</p>
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && filteredQueue.length === 0 && (
        <div className="empty-complaints-card">
          <div className="empty-icon">📂</div>
          {queue.length === 0 ? (
            <>
              <h3>Municipal Queue is Clear</h3>
              <p>There are no complaints currently registered in the municipal database.</p>
            </>
          ) : (
            <>
              <h3>No Matching Complaints</h3>
              <p>
                No complaints found matching status "<strong>{statusFilter}</strong>"{' '}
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

      {/* Queue Items */}
      {!isLoading && !error && filteredQueue.length > 0 && (
        <div className="complaints-list">
          {filteredQueue.map((item) => {
            const isExpanded = expandedId === item._id;
            const coords = item.location?.coordinates || [];
            const [lng, lat] = coords;
            const statusKey = (item.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
            const isVerifying = verifyingId === item._id;
            const isStarting = startingId === item._id;
            const teamDisplay = item.assignedTeamName || (item.assignedTo ? `Legacy Staff ${String(item.assignedTo).slice(-6)}` : 'Field Team');

            return (
              <div key={item._id} className="complaint-card officer-card">
                <div className="complaint-header">
                  <div className="complaint-title-meta">
                    <span className="category-pill">{item.category || 'General Civic'}</span>
                    {item.severity && (
                      <span className={`severity-pill severity-${item.severity.toLowerCase()}`}>
                        {item.severity} Priority
                      </span>
                    )}
                    {item.priorityLevel && (
                      <span className={`severity-pill severity-${item.priorityLevel.toLowerCase()}`}>
                        Queue Priority: {item.priorityLevel}
                        {typeof item.priorityScore === 'number' ? ` (${item.priorityScore})` : ''}
                      </span>
                    )}
                    {item.duplicateCheck?.isDuplicate && (
                      <span className="duplicate-flag-pill">
                        Possible Duplicate
                        {item.duplicateCheck.duplicateOf
                          ? ` of #${String(item.duplicateCheck.duplicateOf).slice(-6)}`
                          : ''}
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
                        Geo: {lng !== undefined ? Number(lng).toFixed(5) : 'N/A'},{' '}
                        {lat !== undefined ? Number(lat).toFixed(5) : 'N/A'}
                      </span>
                    </div>

                    <div className="meta-pill id-pill">
                      <span className="meta-icon">🆔</span>
                      <span className="meta-text">Ticket #{item._id.slice(-6)}</span>
                    </div>

                    <div className="meta-pill">
                      <span className="meta-icon">👍</span>
                      <span className="meta-text">Support: {item.supportCount ?? 0}</span>
                    </div>

                    {item.citizen && (
                      <div className="meta-pill">
                        <span className="meta-icon">👤</span>
                        <span className="meta-text">Citizen: {item.citizen}</span>
                      </div>
                    )}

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

                  {item.imageUrl && (
                    <ComplaintPhotoThumbnail
                      imageUrl={item.imageUrl}
                      alt={`Citizen photograph for ticket #${item._id.slice(-6)}`}
                    />
                  )}

                  <ComplaintAiInsights complaint={item} role="officer" />

                  {/* Officer Street View 360° Reference Panel */}
                  {(streetViewById[item._id] || item.locationVerification?.status !== 'not_checked') &&
                    streetViewById[item._id] && (
                      <div className="street-view-panel">
                        <div className="street-view-header">
                          <strong>🌐 Street View 360° Reference</strong>
                          <span className="admin-muted">
                            Status: {streetViewById[item._id].status}
                            {streetViewById[item._id].imageryDate
                              ? ` • Imagery Date: ${streetViewById[item._id].imageryDate}`
                              : ''}
                          </span>
                        </div>

                        {streetViewById[item._id].available && streetViewById[item._id].imageObjectUrl && (
                          <img
                            src={streetViewById[item._id].imageObjectUrl}
                            alt={`Street View reference for ticket #${item._id.slice(-6)}`}
                            className="street-view-preview-img"
                          />
                        )}

                        {streetViewById[item._id].error && (
                          <p className="street-view-error">{streetViewById[item._id].error}</p>
                        )}
                        {streetViewById[item._id].imageError && (
                          <p className="street-view-error">{streetViewById[item._id].imageError}</p>
                        )}

                        <p className="street-view-disclaimer">
                          {streetViewById[item._id].note ||
                            'Street View imagery may be historical and is reference material only; it does not prove a complaint is genuine.'}
                        </p>

                        {streetViewById[item._id].referenceUrl && (
                          <a
                            href={streetViewById[item._id].referenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="meta-pill link-pill"
                          >
                            Open Interactive 360° Panorama
                          </a>
                        )}
                      </div>
                    )}
                </div>

                {/* 5-Stage Visual Lifecycle Tracker */}
                <div className="tracker-wrapper">
                  <ComplaintLifecycleTracker status={item.status} complaint={item} />
                </div>

                {/* Officer Operational Actions Bar */}
                <div className="officer-actions-bar">
                  <div className="action-buttons-group">
                    {/* Verify Action - ONLY for Reported status */}
                    {item.status === 'Reported' && (
                      <button
                        type="button"
                        className="btn-action btn-verify"
                        onClick={() => handleVerify(item._id)}
                        disabled={isVerifying}
                      >
                        {isVerifying ? (
                          <>
                            <span className="spinner-small"></span>
                            Verifying...
                          </>
                        ) : (
                          '✔️ Verify Incident'
                        )}
                      </button>
                    )}

                    {/* Assign Action - ONLY for Verified status */}
                    {item.status === 'Verified' && (
                      <button
                        type="button"
                        className="btn-action btn-assign"
                        onClick={() => setAssigningComplaint(item)}
                      >
                        👷 Assign Field Team
                      </button>
                    )}

                    {/* Start Work Action - ONLY for Assigned status */}
                    {item.status === 'Assigned' && (
                      <>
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
                            '▶️ Start Work'
                          )}
                        </button>
                        <div className="assigned-status-notice">
                          <span className="notice-dot purple"></span>
                          <span>
                            Team: <code>{teamDisplay}</code>
                            {item.assignedTeamId ? ` (${item.assignedTeamId})` : ''}
                          </span>
                        </div>
                      </>
                    )}

                    {/* Confirm Resolution Action - ONLY for In Progress status */}
                    {item.status === 'In Progress' && (
                      <>
                        <button
                          type="button"
                          className="btn-action btn-resolve-work"
                          onClick={() => setResolvingComplaint(item)}
                        >
                          🏁 Confirm Resolution
                        </button>
                        <div className="assigned-status-notice">
                          <span className="notice-dot orange"></span>
                          <span>In Progress — <code>{teamDisplay}</code></span>
                        </div>
                      </>
                    )}

                    {item.status === 'Resolved' && (
                      <div className="assigned-status-notice">
                        <span className="notice-dot green"></span>
                        <span>Resolved on {new Date(item.resolvedAt || item.updatedAt).toLocaleDateString()}</span>
                      </div>
                    )}
                  </div>

                  <div className="officer-card-right-actions">
                    <button
                      type="button"
                      className="btn-secondary street-view-btn"
                      onClick={() => handleCheckStreetView(item._id)}
                      disabled={streetViewLoadingId === item._id}
                    >
                      {streetViewLoadingId === item._id ? 'Checking...' : '🌐 Street View'}
                    </button>

                    <button
                      type="button"
                      className="expand-details-btn"
                      onClick={() => toggleExpand(item._id)}
                    >
                      {isExpanded ? '▲ Hide Audit Log' : '▼ View Audit Log'}
                    </button>
                  </div>
                </div>

                {/* Expandable Audit Log Details */}
                {isExpanded && (
                  <div className="complaint-audit-details">
                    <div className="audit-row">
                      <span className="audit-label">Full Complaint ID:</span>
                      <code>{item._id}</code>
                    </div>

                    <div className="audit-row">
                      <span className="audit-label">Reporting Citizen ID:</span>
                      <code>{item.citizen}</code>
                    </div>

                    <div className="audit-row">
                      <span className="audit-label">Reported Timestamp:</span>
                      <span>{new Date(item.createdAt).toString()}</span>
                    </div>

                    {item.verifiedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Verified At:</span>
                        <span>{new Date(item.verifiedAt).toString()}</span>
                        {item.verifiedBy && (
                          <span className="meta-text">(Officer ID: <code>{item.verifiedBy}</code>)</span>
                        )}
                      </div>
                    )}

                    {item.assignedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Assigned At:</span>
                        <span>{new Date(item.assignedAt).toString()}</span>
                        {item.assignedTeamName && (
                          <span className="meta-text">(Team: <code>{item.assignedTeamName}</code>{item.assignedTeamId ? ` / ${item.assignedTeamId}` : ''})</span>
                        )}
                        {!item.assignedTeamName && item.assignedTo && (
                          <span className="meta-text">(Legacy Staff ID: <code>{item.assignedTo}</code>)</span>
                        )}
                      </div>
                    )}

                    {item.startedAt && (
                      <div className="audit-row">
                        <span className="audit-label">Started At:</span>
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
                        <span className="audit-label">Resolution Note:</span>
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

      {/* Field Team Assignment Modal */}
      <AssignStaffModal
        isOpen={Boolean(assigningComplaint)}
        onClose={() => setAssigningComplaint(null)}
        complaint={assigningComplaint}
        onAssignSuccess={handleAssignSuccess}
      />

      {/* Officer Resolution Confirmation Modal */}
      <ResolveComplaintModal
        isOpen={Boolean(resolvingComplaint)}
        onClose={() => setResolvingComplaint(null)}
        complaint={resolvingComplaint}
        onResolveSuccess={handleResolveSuccess}
      />
    </div>
  );
}
