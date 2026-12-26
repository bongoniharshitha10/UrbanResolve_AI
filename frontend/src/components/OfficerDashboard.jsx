import React, { useState, useEffect } from 'react';
import {
  getOfficerQueue,
  verifyComplaint,
  startComplaint,
  checkComplaintStreetView,
  fetchOfficerStreetViewImageUrl,
} from '../services/api';
import { UrbanResolveLogo } from './Navbar';
import ComplaintLifecycleTracker from './ComplaintLifecycleTracker';
import ComplaintPhotoThumbnail from './ComplaintPhotoThumbnail';
import ComplaintAiInsights from './ComplaintAiInsights';
import AssignStaffModal from './AssignStaffModal';
import ResolveComplaintModal from './ResolveComplaintModal';

const VERIFY_CATEGORY_TO_DEPT = {
  'Road Damage': 'Roads / Public Works Department',
  Garbage: 'Sanitation Department',
  'Water Leakage': 'Water Supply Department',
  Streetlight: 'Electrical Department',
  Drainage: 'Drainage Maintenance Department',
  'Roads & Footpaths': 'Roads / Public Works Department',
  'Garbage & Solid Waste': 'Sanitation Department',
  'Street Lighting': 'Electrical Department',
  'Drainage & Water Supply': 'Water Supply / Drainage Department',
  Other: 'General Municipal Department',
};

const VERIFY_CATEGORY_OPTIONS = [
  'Road Damage',
  'Garbage',
  'Water Leakage',
  'Streetlight',
  'Drainage',
  'Other',
];

const VERIFY_DEPARTMENT_OPTIONS = [
  'Roads / Public Works Department',
  'Sanitation Department',
  'Water Supply Department',
  'Electrical Department',
  'Drainage Maintenance Department',
  'Water Supply / Drainage Department',
  'General Municipal Department',
];

export default function OfficerDashboard({
  user,
  onOpenAuth,
  onGoHome,
  onLogout,
}) {
  const [queue, setQueue] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);

  const [statusFilter, setStatusFilter] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [verifyingId, setVerifyingId] = useState(null);
  const [startingId, setStartingId] = useState(null);
  const [assigningComplaint, setAssigningComplaint] = useState(null);
  const [resolvingComplaint, setResolvingComplaint] = useState(null);
  const [verifyOverrides, setVerifyOverrides] = useState({});
  const [streetViewById, setStreetViewById] = useState({});
  const [streetViewLoadingId, setStreetViewLoadingId] = useState(null);

  const isOfficer = user && user.role === 'officer';

  const loadQueue = async () => {
    if (!isOfficer) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getOfficerQueue();
      const list = Array.isArray(data) ? data : [];
      setQueue(list);
      if (list.length > 0) {
        setSelectedId((prev) => (prev && list.some((c) => c._id === prev) ? prev : list[0]._id));
      }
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

  const handleVerify = async (complaintId) => {
    setVerifyingId(complaintId);
    setActionFeedback(null);
    setError(null);
    try {
      const override = verifyOverrides[complaintId] || {};
      const payload = {};
      if (typeof override.category === 'string' && override.category.trim()) {
        payload.category = override.category.trim();
      }
      if (typeof override.department === 'string' && override.department.trim()) {
        payload.department = override.department.trim();
      }
      const updated = await verifyComplaint(complaintId, payload);
      setActionFeedback({
        type: 'success',
        message: `Complaint #${complaintId.slice(-6)} verified successfully.`,
      });
      setQueue((prev) => prev.map((c) => (c._id === complaintId ? updated : c)));
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err.message || 'Failed to verify complaint.',
      });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleAssignSuccess = (updatedComplaint) => {
    const teamLabel = updatedComplaint.assignedTeamName || 'Municipal Field Team';
    setActionFeedback({
      type: 'success',
      message: `Complaint #${updatedComplaint._id.slice(-6)} assigned to ${teamLabel}.`,
    });
    setQueue((prev) =>
      prev.map((c) => (c._id === updatedComplaint._id ? updatedComplaint : c))
    );
  };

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
      setQueue((prev) => prev.map((c) => (c._id === complaintId ? updated : c)));
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err.message || 'Failed to start field work.',
      });
    } finally {
      setStartingId(null);
    }
  };

  const handleResolveSuccess = (updatedComplaint) => {
    setActionFeedback({
      type: 'success',
      message: `Complaint #${updatedComplaint._id.slice(-6)} confirmed Resolved.`,
    });
    setQueue((prev) =>
      prev.map((c) => (c._id === updatedComplaint._id ? updatedComplaint : c))
    );
  };

  const reportedCount = queue.filter((c) => c.status === 'Reported').length;
  const activeCount = queue.filter((c) => ['Verified', 'Assigned', 'In Progress'].includes(c.status)).length;
  const resolvedCount = queue.filter((c) => c.status === 'Resolved').length;

  const filteredQueue = queue.filter((c) => {
    const matchesStatus =
      statusFilter === 'All' || c.status?.toLowerCase() === statusFilter.toLowerCase();
    const matchesSeverity =
      severityFilter === 'All' ||
      c.severity?.toLowerCase() === severityFilter.toLowerCase() ||
      c.priorityLevel?.toLowerCase() === severityFilter.toLowerCase();
    const matchesSearch =
      !searchQuery.trim() ||
      c.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.department?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c._id?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSeverity && matchesSearch;
  });

  const selectedComplaint =
    filteredQueue.find((c) => c._id === selectedId) || filteredQueue[0] || null;

  if (!isOfficer) {
    return (
      <div className="officer-restricted-view">
        <div className="card restricted-card">
          <h2>Municipal Officer Access Required</h2>
          <p className="admin-muted">
            This workspace is restricted to authenticated users with the <strong>officer</strong> role.
          </p>
          <button type="button" className="btn-teal" onClick={onOpenAuth} style={{ marginTop: '12px' }}>
            Sign In as Municipal Officer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-app-shell">
      <aside className="app-sidebar">
        <div>
          <div className="sidebar-brand-row">
            <UrbanResolveLogo />
            <div>
              <div className="brand-title">UrbanResolve AI</div>
              <div className="admin-muted" style={{ fontSize: '11px' }}>Officer Portal</div>
            </div>
          </div>

          <nav className="sidebar-nav-list" aria-label="Officer Sidebar Navigation">
            <button type="button" className="sidebar-nav-btn" onClick={onGoHome}>
              <span>🏠</span>
              <span>Home</span>
            </button>
            <button type="button" className="sidebar-nav-btn active">
              <span>🛡️</span>
              <span>Complaint Queue</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-user-footer">
          <div className="sidebar-user-row">
            <div className="user-avatar">
              {user.name ? user.name.charAt(0).toUpperCase() : 'O'}
            </div>
            <div className="user-details">
              <span className="user-name">{user.name}</span>
              <span className="user-role">{user.email}</span>
            </div>
          </div>
          <button type="button" className="btn-logout" onClick={onLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      <div className="dashboard-main-column">
        <header className="dashboard-topbar">
          <div className="dashboard-topbar-title">
            <h1>Officer Dashboard</h1>
          </div>

          <div className="dashboard-topbar-right">
            <div className="search-box" style={{ minWidth: '240px' }}>
              <span className="search-icon">🔍</span>
              <input
                type="text"
                placeholder="Search queue..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button type="button" className="search-clear-btn" onClick={() => setSearchQuery('')}>
                  ✕
                </button>
              )}
            </div>

            <button type="button" className="btn-secondary" onClick={loadQueue} disabled={isLoading}>
              {isLoading ? <span className="spinner-small"></span> : 'Refresh Queue'}
            </button>
          </div>
        </header>

        <div className="dashboard-content-body">
          {/* Workload Summary Cards */}
          <div className="kpi-grid-4">
            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Total Queue</span>
                <span className="kpi-icon">📁</span>
              </div>
              <span className="kpi-count">{queue.length}</span>
              <span className="kpi-hint">Sorted by priority</span>
            </div>
            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Needs Verification</span>
                <span className="kpi-icon">🟡</span>
              </div>
              <span className="kpi-count">{reportedCount}</span>
              <span className="kpi-hint">Status: Reported</span>
            </div>
            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Active Field Work</span>
                <span className="kpi-icon">🛠️</span>
              </div>
              <span className="kpi-count">{activeCount}</span>
              <span className="kpi-hint">Verified / Assigned / In Progress</span>
            </div>
            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Resolved</span>
                <span className="kpi-icon">✓</span>
              </div>
              <span className="kpi-count">{resolvedCount}</span>
              <span className="kpi-hint">Completed tickets</span>
            </div>
          </div>

          {actionFeedback && (
            <div className={`auth-alert ${actionFeedback.type === 'success' ? 'success' : 'error'}`}>
              <span>{actionFeedback.message}</span>
              <button
                type="button"
                className="search-clear-btn"
                style={{ position: 'static', marginLeft: 'auto' }}
                onClick={() => setActionFeedback(null)}
              >
                ✕
              </button>
            </div>
          )}

          {error && (
            <div className="auth-alert error">
              <span>{error}</span>
            </div>
          )}

          {/* Filter Row */}
          <div className="complaint-controls-bar">
            <select
              className="filter-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter queue by status"
            >
              <option value="All">All Statuses</option>
              <option value="Reported">Reported</option>
              <option value="Verified">Verified</option>
              <option value="Assigned">Assigned</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
            </select>

            <select
              className="filter-select"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              aria-label="Filter queue by priority or severity"
            >
              <option value="All">All Priorities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>

          {isLoading ? (
            <div className="loading-state">
              <div className="loading-spinner-large"></div>
              <p>Loading municipal complaint queue...</p>
            </div>
          ) : filteredQueue.length === 0 ? (
            <div className="empty-complaints-card">
              <h3>{queue.length === 0 ? 'Municipal Queue is Clear' : 'No Matching Complaints'}</h3>
              <p className="admin-muted">
                {queue.length === 0
                  ? 'No complaints are currently registered in the database.'
                  : 'Adjust your status, priority, or search filters.'}
              </p>
            </div>
          ) : (
            <div className="officer-workspace-grid">
              <div className="officer-queue-panel" role="listbox" aria-label="Priority Complaint Queue">
                {filteredQueue.map((item) => {
                  const prioKey = (item.priorityLevel || item.severity || 'low').toLowerCase();
                  const statusKey = (item.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
                  const coords = item.location?.coordinates || [];
                  const [lng, lat] = coords;
                  const isSelected = selectedComplaint?._id === item._id;

                  return (
                    <button
                      key={item._id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`officer-queue-item prio-${prioKey} ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedId(item._id)}
                    >
                      <div className="queue-item-top">
                        <span className="queue-item-title">
                          {item.category || item.aiDetection?.primaryIssue || 'Civic Issue'}
                        </span>
                        <span className={`status-pill status-${statusKey}`}>{item.status}</span>
                      </div>

                      <p className="queue-item-desc">{item.description}</p>

                      <div className="queue-item-meta">
                        <span>
                          {lat !== undefined ? Number(lat).toFixed(4) : 'N/A'},{' '}
                          {lng !== undefined ? Number(lng).toFixed(4) : 'N/A'}
                        </span>
                        <span>
                          {item.priorityLevel || item.severity || 'Medium'}
                          {typeof item.priorityScore === 'number' ? ` (${item.priorityScore})` : ''}
                        </span>
                        <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedComplaint && (() => {
                const item = selectedComplaint;
                const coords = item.location?.coordinates || [];
                const [lng, lat] = coords;
                const statusKey = (item.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
                const isVerifying = verifyingId === item._id;
                const isStarting = startingId === item._id;
                const teamDisplay = item.assignedTeamName || 'Field Team';
                const areaLabel =
                  typeof item.areaName === 'string' && item.areaName.trim()
                    ? item.areaName.trim()
                    : item.ward && item.ward !== 'Unassigned'
                      ? `${item.ward}${item.zone && item.zone !== 'Unassigned' ? `, ${item.zone}` : ''}`
                      : 'Location unavailable';
                const sv = streetViewById[item._id] || (
                  item.locationVerification && item.locationVerification.status !== 'not_checked'
                    ? item.locationVerification
                    : null
                );

                return (
                  <div className="officer-detail-panel">
                    <div className="complaint-header">
                      <div className="complaint-title-meta">
                        <span className="category-pill">
                          {item.category || item.aiDetection?.primaryIssue || 'Civic Issue'}
                        </span>
                        <span className={`status-pill status-${statusKey}`}>{item.status}</span>
                        {item.duplicateCheck?.isDuplicate && (
                          <span className="duplicate-flag-pill">
                            Possible Duplicate
                            {item.duplicateCheck.duplicateOf
                              ? ` of #${String(item.duplicateCheck.duplicateOf).slice(-6)}`
                              : ''}
                          </span>
                        )}
                      </div>
                      <span className="complaint-date">
                        Ticket #{item._id.slice(-6)} • {new Date(item.createdAt).toLocaleString()}
                      </span>
                    </div>

                    <p className="complaint-description">{item.description}</p>

                    <div className="tracker-wrapper">
                      <ComplaintLifecycleTracker status={item.status} complaint={item} />
                    </div>

                    <div className="officer-meta-cards">
                      <div className="officer-meta-card">
                        <span>Severity</span>
                        <strong>{item.aiSeverity || item.severity || 'N/A'}</strong>
                      </div>
                      <div className="officer-meta-card">
                        <span>Priority</span>
                        <strong>
                          {item.priorityLevel || 'Medium'}
                          {typeof item.priorityScore === 'number' ? ` (${item.priorityScore})` : ''}
                        </strong>
                      </div>
                      <div className="officer-meta-card">
                        <span>Department</span>
                        <strong>{item.department || 'General Municipal'}</strong>
                      </div>
                      <div className="officer-meta-card">
                        <span>Ward / Zone</span>
                        <strong>
                          {item.ward || 'Unassigned'} / {item.zone || 'Unassigned'}
                        </strong>
                      </div>
                    </div>

                    <div className="complaint-meta-grid">
                      <span className="meta-pill">📍 Area: {areaLabel}</span>
                      <span className="meta-pill">
                        Coordinates: {lat !== undefined ? Number(lat).toFixed(5) : 'N/A'},{' '}
                        {lng !== undefined ? Number(lng).toFixed(5) : 'N/A'}
                      </span>
                      <span className="meta-pill">👍 Support: {item.supportCount ?? 0}</span>
                      {item.assignedTeamName && (
                        <span className="meta-pill">
                          👷 Team: {teamDisplay}
                          {item.assignedTeamId ? ` (${item.assignedTeamId})` : ''}
                        </span>
                      )}
                    </div>

                    <ComplaintAiInsights complaint={item} role="officer" />

                    {item.status === 'Resolved' && item.feedback?.rating && (
                      <div className="feedback-summary-card">
                        <div className="feedback-summary-header">
                          <span className="feedback-stars" aria-label={`Citizen rated ${item.feedback.rating} out of 5 stars`}>
                            {'★'.repeat(item.feedback.rating)}
                            {'☆'.repeat(5 - item.feedback.rating)}
                          </span>
                          <span className="admin-muted" style={{ fontSize: '12px' }}>
                            Citizen Feedback: <strong>{item.feedback.rating}/5</strong>
                            {item.feedback.submittedAt
                              ? ` • ${new Date(item.feedback.submittedAt).toLocaleDateString()}`
                              : ''}
                          </span>
                        </div>
                        {item.feedback.comment && (
                          <p className="feedback-comment-text">"{item.feedback.comment}"</p>
                        )}
                      </div>
                    )}

                    <div className="officer-media-compare">
                      <div className="media-box">
                        <div className="media-box-title">
                          <span>Citizen Photograph</span>
                          {item.imageUrl && (
                            <a href={item.imageUrl} target="_blank" rel="noopener noreferrer">
                              Open Full
                            </a>
                          )}
                        </div>
                        {item.imageUrl ? (
                          <ComplaintPhotoThumbnail
                            imageUrl={item.imageUrl}
                            alt={`Citizen photograph for ticket #${item._id.slice(-6)}`}
                          />
                        ) : (
                          <p className="admin-muted">No citizen photograph attached.</p>
                        )}
                      </div>

                      <div className="media-box">
                        <div className="media-box-title">
                          <span>Street View Verification (Reference)</span>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => handleCheckStreetView(item._id)}
                            disabled={streetViewLoadingId === item._id}
                          >
                            {streetViewLoadingId === item._id ? 'Checking...' : 'Check Street View'}
                          </button>
                        </div>

                        <p className="admin-muted" style={{ margin: '0 0 8px', fontSize: '12px' }}>
                          <strong>Location:</strong> {areaLabel} (
                          {lat !== undefined ? Number(lat).toFixed(5) : 'N/A'},{' '}
                          {lng !== undefined ? Number(lng).toFixed(5) : 'N/A'})
                        </p>

                        {!sv ? (
                          <p className="admin-muted">
                            Click "Check Street View" to check imagery availability and load
                            reference Street View for manual comparison.
                          </p>
                        ) : (
                          <>
                            <p className="admin-muted" style={{ margin: '0 0 8px' }}>
                              Availability:{' '}
                              <span
                                className={`sv-status-badge sv-status-${sv.available ? 'available' : 'unavailable'
                                  }`}
                              >
                                {sv.available ? 'Available' : sv.status || 'Unavailable'}
                              </span>
                              {sv.imageryDate ? ` • Imagery Date: ${sv.imageryDate}` : ''}
                            </p>

                            {sv.available && sv.imageObjectUrl && (
                              <img
                                src={sv.imageObjectUrl}
                                alt={`Street View reference for ticket #${item._id.slice(-6)}`}
                                className="street-view-preview-img"
                              />
                            )}

                            {sv.available && !sv.imageObjectUrl && (
                              <p className="admin-muted" style={{ margin: '0 0 8px' }}>
                                Street View metadata is available. Click "Check Street View" to
                                load the reference preview image.
                              </p>
                            )}

                            {!sv.available && !sv.error && (
                              <p className="street-view-error">
                                Street View imagery is unavailable for this location. Continue
                                manual verification using the citizen photograph.
                              </p>
                            )}

                            {sv.error && <p className="street-view-error">{sv.error}</p>}
                            {sv.imageError && <p className="street-view-error">{sv.imageError}</p>}

                            <p className="street-view-disclaimer">
                              {sv.note ||
                                'Street View imagery may be historical and is reference material only; it does not prove a complaint is genuine.'}
                            </p>

                            {sv.available && sv.referenceUrl && (
                              <a
                                href={sv.referenceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="link-pill"
                                style={{ display: 'inline-block', marginTop: '6px', fontSize: '13px' }}
                              >
                                Open Interactive 360° Panorama
                              </a>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="officer-actions-bar">
                      <div className="action-buttons-group" style={{ flexWrap: 'wrap' }}>
                        {item.status === 'Reported' && (
                          <>
                            <select
                              className="filter-select"
                              aria-label="Verify or correct complaint category"
                              value={verifyOverrides[item._id]?.category ?? item.category ?? ''}
                              disabled={isVerifying}
                              onChange={(e) => {
                                const nextCategory = e.target.value;
                                const mappedDept = VERIFY_CATEGORY_TO_DEPT[nextCategory];
                                setVerifyOverrides((prev) => ({
                                  ...prev,
                                  [item._id]: {
                                    ...prev[item._id],
                                    category: nextCategory,
                                    ...(mappedDept ? { department: mappedDept } : {}),
                                  },
                                }));
                              }}
                            >
                              <option value="">Keep Category ({item.category || 'Uncategorized'})</option>
                              {VERIFY_CATEGORY_OPTIONS.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>

                            <select
                              className="filter-select"
                              aria-label="Verify or correct department"
                              value={verifyOverrides[item._id]?.department ?? item.department ?? ''}
                              disabled={isVerifying}
                              onChange={(e) => {
                                const nextDept = e.target.value;
                                setVerifyOverrides((prev) => ({
                                  ...prev,
                                  [item._id]: {
                                    ...prev[item._id],
                                    department: nextDept,
                                  },
                                }));
                              }}
                            >
                              <option value="">Keep Dept ({item.department || 'General Municipal Department'})</option>
                              {VERIFY_DEPARTMENT_OPTIONS.map((dept) => (
                                <option key={dept} value={dept}>
                                  {dept}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              className="btn-teal"
                              onClick={() => handleVerify(item._id)}
                              disabled={isVerifying}
                            >
                              {isVerifying ? 'Verifying...' : 'Verify Incident'}
                            </button>
                          </>
                        )}

                        {item.status === 'Verified' && (
                          <button
                            type="button"
                            className="btn-teal"
                            onClick={() => setAssigningComplaint(item)}
                          >
                            Assign Field Team
                          </button>
                        )}

                        {item.status === 'Assigned' && (
                          <button
                            type="button"
                            className="btn-teal"
                            onClick={() => handleStartWork(item._id)}
                            disabled={isStarting}
                          >
                            {isStarting ? 'Starting...' : 'Start Work'}
                          </button>
                        )}

                        {item.status === 'In Progress' && (
                          <button
                            type="button"
                            className="btn-teal"
                            onClick={() => setResolvingComplaint(item)}
                          >
                            Confirm Resolution
                          </button>
                        )}

                        {item.status === 'Resolved' && (
                          <span className="status-pill status-resolved">
                            Resolved on{' '}
                            {new Date(item.resolvedAt || item.updatedAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>

                      <span className="admin-muted">
                        Record ID: <code>{item._id}</code>
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      <AssignStaffModal
        isOpen={Boolean(assigningComplaint)}
        complaint={assigningComplaint}
        onClose={() => setAssigningComplaint(null)}
        onSuccess={handleAssignSuccess}
      />

      <ResolveComplaintModal
        isOpen={Boolean(resolvingComplaint)}
        complaint={resolvingComplaint}
        onClose={() => setResolvingComplaint(null)}
        onSuccess={handleResolveSuccess}
      />
    </div>
  );
}
