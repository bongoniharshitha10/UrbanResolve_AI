import React, { useState, useEffect, useCallback } from 'react';
import {
  getMyComplaints,
  getCommunityComplaints,
  supportComplaint,
  withdrawComplaint,
  submitComplaintFeedback,
} from '../services/api';
import { UrbanResolveLogo } from './Navbar';
import ComplaintLifecycleTracker from './ComplaintLifecycleTracker';
import ComplaintPhotoThumbnail from './ComplaintPhotoThumbnail';
import ComplaintAiInsights from './ComplaintAiInsights';

const COMMUNITY_CATEGORIES = [
  'Roads & Footpaths',
  'Garbage & Solid Waste',
  'Street Lighting',
  'Drainage & Water Supply',
  'Traffic & Signage',
  'Parks & Public Spaces',
  'Other',
];

const formatReadableLocation = (item) => {
  if (!item || typeof item !== 'object') return 'Location unavailable';
  if (typeof item.locationLabel === 'string' && item.locationLabel.trim()) {
    return item.locationLabel.trim();
  }
  const area = typeof item.areaName === 'string' ? item.areaName.trim() : '';
  if (area && area !== 'Unassigned') {
    return area;
  }
  const ward = typeof item.ward === 'string' ? item.ward.trim() : '';
  const zone = typeof item.zone === 'string' ? item.zone.trim() : '';
  const hasWard = Boolean(ward && ward !== 'Unassigned');
  const hasZone = Boolean(zone && zone !== 'Unassigned');
  if (hasWard && hasZone) return `${ward}, ${zone}`;
  if (hasWard) return ward;
  if (hasZone) return zone;
  return 'Location unavailable';
};

export default function CitizenDashboard({
  user,
  onOpenAuth,
  onOpenReport,
  onGoHome,
  onLogout,
  refreshTrigger,
}) {
  const [sidebarView, setSidebarView] = useState('overview'); // 'overview' | 'my-complaints' | 'community' | 'profile'
  const [complaints, setComplaints] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [statusGroupFilter, setStatusGroupFilter] = useState('All'); // 'All' | 'Active' | 'Resolved'
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'priority'
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [expandedDescriptions, setExpandedDescriptions] = useState({});
  const [supportingId, setSupportingId] = useState(null);
  const [supportFeedback, setSupportFeedback] = useState(null);
  const [withdrawTarget, setWithdrawTarget] = useState(null);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawError, setWithdrawError] = useState(null);
  const [feedbackTarget, setFeedbackTarget] = useState(null);
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState(null);

  const [communityComplaints, setCommunityComplaints] = useState([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState(null);
  const [communityCategory, setCommunityCategory] = useState('');
  const [communityPage, setCommunityPage] = useState(1);
  const [communityPagination, setCommunityPagination] = useState({
    page: 1,
    limit: 6,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  const loadCommunityFeed = useCallback(async () => {
    if (!user || user.role !== 'citizen') {
      setCommunityComplaints([]);
      return;
    }
    setCommunityLoading(true);
    setCommunityError(null);
    try {
      const res = await getCommunityComplaints({
        page: communityPage,
        limit: 6,
        category: communityCategory,
      });
      setCommunityComplaints(Array.isArray(res?.complaints) ? res.complaints : []);
      if (res?.pagination) {
        setCommunityPagination(res.pagination);
      }
    } catch (err) {
      setCommunityError(err.message || 'Failed to load community complaints.');
    } finally {
      setCommunityLoading(false);
    }
  }, [user, communityPage, communityCategory]);

  useEffect(() => {
    loadCommunityFeed();
  }, [loadCommunityFeed]);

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

  const activeReportsCount = complaints.filter(
    (c) => c.status !== 'Resolved' && c.status !== 'Withdrawn'
  ).length;
  const resolvedCount = complaints.filter((c) => c.status === 'Resolved').length;
  const totalSupportsReceived = complaints.reduce(
    (sum, c) => sum + (typeof c.supportCount === 'number' ? c.supportCount : 0),
    0
  );

  const filteredComplaints = complaints
    .filter((c) => {
      const isResolved = c.status === 'Resolved';
      const isWithdrawn = c.status === 'Withdrawn';
      const matchesGroup =
        statusGroupFilter === 'All' ||
        (statusGroupFilter === 'Active' && !isResolved && !isWithdrawn) ||
        (statusGroupFilter === 'Resolved' && isResolved) ||
        (statusGroupFilter === 'Withdrawn' && isWithdrawn);
      const matchesSearch =
        !searchQuery.trim() ||
        c.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.department?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c._id?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesGroup && matchesSearch;
    })
    .sort((a, b) => {
      if (sortBy === 'priority') {
        const diff = (b.priorityScore || 0) - (a.priorityScore || 0);
        if (diff !== 0) return diff;
      }
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const toggleDescription = (id) => {
    setExpandedDescriptions((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderExpandableDescription = (id, text) => {
    const safeText = typeof text === 'string' ? text.trim() : '';
    if (!safeText) return null;
    const LIMIT = 140;
    const isLong = safeText.length > LIMIT;
    const isOpen = Boolean(expandedDescriptions[id]);
    const displayText = isLong && !isOpen ? `${safeText.slice(0, LIMIT).trimEnd()}...` : safeText;

    return (
      <div className="complaint-description-wrap">
        <p className="complaint-description">{displayText}</p>
        {isLong && (
          <button
            type="button"
            className="read-more-btn"
            onClick={() => toggleDescription(id)}
          >
            {isOpen ? 'Read less' : 'Read more'}
          </button>
        )}
      </div>
    );
  };

  const openWithdrawDialog = (complaint) => {
    setWithdrawTarget(complaint);
    setWithdrawReason('');
    setWithdrawError(null);
  };

  const closeWithdrawDialog = () => {
    if (withdrawBusy) return;
    setWithdrawTarget(null);
    setWithdrawReason('');
    setWithdrawError(null);
  };

  const openFeedbackDialog = (complaint) => {
    setFeedbackTarget(complaint);
    setFeedbackRating(5);
    setFeedbackComment('');
    setFeedbackError(null);
  };

  const closeFeedbackDialog = () => {
    if (feedbackBusy) return;
    setFeedbackTarget(null);
    setFeedbackRating(5);
    setFeedbackComment('');
    setFeedbackError(null);
  };

  const handleConfirmFeedback = async (e) => {
    e.preventDefault();
    if (feedbackBusy || !feedbackTarget?._id) return;
    if (!Number.isInteger(feedbackRating) || feedbackRating < 1 || feedbackRating > 5) {
      setFeedbackError('Please select a rating between 1 and 5 stars.');
      return;
    }
    setFeedbackBusy(true);
    setFeedbackError(null);
    try {
      const res = await submitComplaintFeedback(feedbackTarget._id, {
        rating: feedbackRating,
        comment: feedbackComment.trim() || undefined,
      });
      setComplaints((prev) =>
        prev.map((c) =>
          c._id === feedbackTarget._id
            ? { ...c, feedback: res?.feedback || { rating: feedbackRating, comment: feedbackComment.trim() || undefined, submittedAt: new Date().toISOString() } }
            : c
        )
      );
      setSupportFeedback({
        type: 'success',
        message: res?.message || `Thank you! Feedback submitted for ticket #${feedbackTarget._id.slice(-6)}.`,
      });
      setFeedbackTarget(null);
      setFeedbackComment('');
    } catch (err) {
      setFeedbackError(err.message || 'Unable to submit feedback.');
    } finally {
      setFeedbackBusy(false);
    }
  };

  const handleConfirmWithdraw = async (e) => {
    e.preventDefault();
    if (withdrawBusy || !withdrawTarget?._id) return;
    setWithdrawBusy(true);
    setWithdrawError(null);
    try {
      const updated = await withdrawComplaint(withdrawTarget._id, {
        reason: withdrawReason.trim() || undefined,
      });
      setComplaints((prev) =>
        prev.map((c) => (c._id === withdrawTarget._id ? { ...c, ...updated } : c))
      );
      setSupportFeedback({
        type: 'success',
        message: `Complaint #${withdrawTarget._id.slice(-6)} has been withdrawn.`,
      });
      setWithdrawTarget(null);
      setWithdrawReason('');
    } catch (err) {
      setWithdrawError(err.message || 'Unable to withdraw complaint.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handleSupport = async (complaintId) => {
    setSupportingId(complaintId);
    setSupportFeedback(null);
    try {
      const res = await supportComplaint(complaintId);
      const userId = user?.id || user?._id;
      setComplaints((prev) =>
        prev.map((c) => {
          if (c._id !== complaintId) return c;
          const existingSupporters = Array.isArray(c.supporters) ? c.supporters : [];
          const nextSupporters =
            userId && !existingSupporters.some((id) => String(id) === String(userId))
              ? [...existingSupporters, userId]
              : existingSupporters;
          return {
            ...c,
            supportCount:
              typeof res?.supportCount === 'number' ? res.supportCount : (c.supportCount || 0) + 1,
            priorityScore:
              typeof res?.priorityScore === 'number' ? res.priorityScore : c.priorityScore,
            priorityLevel: res?.priorityLevel || c.priorityLevel,
            supporters: nextSupporters,
          };
        })
      );
      setCommunityComplaints((prev) =>
        prev.map((c) =>
          c._id === complaintId
            ? {
              ...c,
              supportCount:
                typeof res?.supportCount === 'number' ? res.supportCount : (c.supportCount || 0) + 1,
              priorityScore:
                typeof res?.priorityScore === 'number' ? res.priorityScore : c.priorityScore,
              priorityLevel: res?.priorityLevel || c.priorityLevel,
              supportedByCurrentUser: true,
            }
            : c
        )
      );
      setSupportFeedback({ type: 'success', message: 'Support recorded for this complaint.' });
    } catch (err) {
      let msg = err.message || 'Unable to support complaint.';
      if (err.status === 401) msg = 'Please sign in to support complaints.';
      else if (err.status === 403) msg = 'Only citizen accounts can support complaints.';
      else if (err.status === 404) msg = 'Complaint not found.';
      else if (err.status === 409) msg = 'You have already supported this complaint.';
      setSupportFeedback({ type: 'error', message: msg });
    } finally {
      setSupportingId(null);
    }
  };

  if (!user) {
    return (
      <div className="portal-unauth-view">
        <div className="card restricted-card">
          <h2>Citizen Sign In Required</h2>
          <p className="admin-muted">
            Sign in with your citizen account to report civic issues, track resolutions, and support
            community reports.
          </p>
          <button type="button" className="btn-teal" onClick={onOpenAuth} style={{ marginTop: '12px' }}>
            Sign In / Register
          </button>
        </div>
      </div>
    );
  }

  const renderMyComplaintsSection = () => (
    <section className="section-panel" aria-label="My Complaints">
      <div className="section-panel-header">
        <h2>My Complaints ({filteredComplaints.length})</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <div className="pill-filter-group">
            {['All', 'Active', 'Resolved', 'Withdrawn'].map((grp) => (
              <button
                key={grp}
                type="button"
                className={`pill-filter-btn ${statusGroupFilter === grp ? 'active' : ''}`}
                onClick={() => setStatusGroupFilter(grp)}
              >
                {grp}
              </button>
            ))}
          </div>
          <select
            className="filter-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort your complaints"
          >
            <option value="newest">Sort: Newest</option>
            <option value="priority">Sort: Priority</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="auth-alert error">
          <span>{error}</span>
        </div>
      )}

      {isLoading ? (
        <div className="loading-state">
          <div className="loading-spinner-large"></div>
          <p>Loading your complaints...</p>
        </div>
      ) : !error && filteredComplaints.length === 0 ? (
        <div className="empty-complaints-card">
          <h3>{complaints.length === 0 ? 'No Civic Issues Reported Yet' : 'No Matching Complaints'}</h3>
          <p className="admin-muted">
            {complaints.length === 0
              ? 'Click "Report Issue" to submit a photograph and GPS location.'
              : 'Try changing the filter or search query.'}
          </p>
          {complaints.length === 0 && (
            <button type="button" className="btn-teal" onClick={onOpenReport} style={{ marginTop: '12px' }}>
              + Report Issue
            </button>
          )}
        </div>
      ) : (
        <div className="complaints-list">
          {filteredComplaints.map((item) => {
            const isExpanded = expandedId === item._id;
            const statusKey = (item.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
            const readableLocation = formatReadableLocation(item);

            return (
              <div key={item._id} className="complaint-card">
                <div className={item.imageUrl ? 'citizen-horizontal-card' : ''}>
                  {item.imageUrl && (
                    <div className="citizen-card-media">
                      <ComplaintPhotoThumbnail
                        imageUrl={item.imageUrl}
                        alt={`Photograph for complaint #${item._id.slice(-6)}`}
                      />
                    </div>
                  )}

                  <div className="citizen-card-content">
                    <div className="complaint-header">
                      <div className="complaint-title-meta">
                        <span className="category-pill">
                          {item.category || item.aiDetection?.primaryIssue || 'Civic Issue'}
                        </span>
                        <span className={`status-pill status-${statusKey}`}>{item.status}</span>
                        {item.priorityLevel && (
                          <span className={`severity-pill severity-${item.priorityLevel.toLowerCase()}`}>
                            Priority: {item.priorityLevel}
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
                      </div>
                      <span className="complaint-date">
                        Updated {new Date(item.updatedAt || item.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    {renderExpandableDescription(item._id, item.description)}

                    <div className="complaint-meta-grid">
                      <span className="meta-pill">
                        🏛️ {item.department || 'General Municipal Department'}
                      </span>
                      <span className="meta-pill">
                        📍 {readableLocation}
                      </span>
                      <span className="meta-pill">👍 {item.supportCount ?? 0} supports</span>
                    </div>

                    <ComplaintAiInsights complaint={item} role="citizen" />

                    {item.status === 'Resolved' && item.feedback?.rating && (
                      <div className="feedback-summary-card">
                        <div className="feedback-summary-header">
                          <span className="feedback-stars" aria-label={`Rated ${item.feedback.rating} out of 5 stars`}>
                            {'★'.repeat(item.feedback.rating)}
                            {'☆'.repeat(5 - item.feedback.rating)}
                          </span>
                          <span className="admin-muted" style={{ fontSize: '12px' }}>
                            Your Rating: <strong>{item.feedback.rating}/5</strong>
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

                    <div className="complaint-footer">
                      <span className="admin-muted">Ticket #{item._id.slice(-6)}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        {item.status === 'Resolved' && !item.feedback?.rating && (
                          <button
                            type="button"
                            className="btn-feedback"
                            onClick={() => openFeedbackDialog(item)}
                          >
                            ★ Rate Resolution
                          </button>
                        )}
                        {(item.status === 'Reported' || item.status === 'Verified') && (
                          <button
                            type="button"
                            className="btn-withdraw"
                            onClick={() => openWithdrawDialog(item)}
                          >
                            Withdraw Complaint
                          </button>
                        )}
                        <button
                          type="button"
                          className="expand-details-btn"
                          onClick={() => toggleExpand(item._id)}
                        >
                          {isExpanded ? 'Hide Lifecycle' : 'Track Lifecycle'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <>
                        <div className="tracker-wrapper">
                          <ComplaintLifecycleTracker status={item.status} complaint={item} />
                        </div>
                        <div className="complaint-audit-details">
                          <div className="audit-row">
                            <span className="audit-label">Record ID:</span>
                            <code>{item._id}</code>
                          </div>
                          <div className="audit-row">
                            <span className="audit-label">Ward / Zone:</span>
                            <span>{item.ward || 'Unassigned'} / {item.zone || 'Unassigned'}</span>
                          </div>
                          {item.assignedTeamName && (
                            <div className="audit-row">
                              <span className="audit-label">Assigned Team:</span>
                              <span>{item.assignedTeamName}</span>
                            </div>
                          )}
                          {item.resolutionNote && (
                            <div className="audit-row">
                              <span className="audit-label">Resolution Note:</span>
                              <span>{item.resolutionNote}</span>
                            </div>
                          )}
                          {item.status === 'Withdrawn' && item.withdrawnAt && (
                            <div className="audit-row">
                              <span className="audit-label">Withdrawn At:</span>
                              <span>{new Date(item.withdrawnAt).toLocaleString()}</span>
                            </div>
                          )}
                          {item.status === 'Withdrawn' && item.withdrawalReason && (
                            <div className="audit-row">
                              <span className="audit-label">Withdrawal Reason:</span>
                              <span>{item.withdrawalReason}</span>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderCommunityFeedSection = () => (
    <section className="section-panel" aria-label="Community Feed">
      <div className="section-panel-header">
        <h2>Community Feed ({communityPagination.total})</h2>
        <select
          className="filter-select"
          value={communityCategory}
          onChange={(e) => {
            setCommunityCategory(e.target.value);
            setCommunityPage(1);
          }}
          aria-label="Filter community feed by category"
        >
          <option value="">All Categories</option>
          {COMMUNITY_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
      </div>

      {communityError && (
        <div className="auth-alert error">
          <span>{communityError}</span>
        </div>
      )}

      {communityLoading ? (
        <div className="loading-state">
          <div className="loading-spinner-large"></div>
          <p>Loading community feed...</p>
        </div>
      ) : !communityError && communityComplaints.length === 0 ? (
        <div className="empty-complaints-card">
          <h3>No Community Reports Found</h3>
          <p className="admin-muted">
            {communityCategory
              ? `No active community reports in "${communityCategory}".`
              : 'There are currently no active reports from other citizens.'}
          </p>
        </div>
      ) : (
        <>
          <div className="complaints-list">
            {communityComplaints.map((c) => {
              const cStatusKey = (c.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
              const isBusy = supportingId === c._id;
              const alreadySupported = Boolean(c.supportedByCurrentUser);

              return (
                <div key={c._id} className="complaint-card community-complaint-card">
                  <div className={c.imageUrl ? 'community-horizontal-card' : ''}>
                    {c.imageUrl && (
                      <div className="community-card-media">
                        <ComplaintPhotoThumbnail
                          imageUrl={c.imageUrl}
                          alt={`Community photograph for ${c.category || 'civic'} issue`}
                        />
                      </div>
                    )}

                    <div className="citizen-card-content">
                      <div className="complaint-header">
                        <div className="complaint-title-meta">
                          <span className="category-pill">{c.category || 'Civic Issue'}</span>
                          <span className={`status-pill status-${cStatusKey}`}>{c.status}</span>
                        </div>
                        <span className="complaint-date">
                          {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : 'N/A'}
                        </span>
                      </div>

                      {renderExpandableDescription(`community-${c._id}`, c.description)}

                      <div className="complaint-meta-grid">
                        <span className="meta-pill">
                          📍 {formatReadableLocation(c)}
                        </span>
                        <span className="meta-pill">🏛️ {c.department || 'General Municipal'}</span>
                        <span className="meta-pill">
                          Priority: {c.priorityLevel || 'Medium'}
                          {typeof c.priorityScore === 'number' ? ` (${c.priorityScore})` : ''}
                        </span>
                      </div>

                      <div className="citizen-card-footer">
                        <button
                          type="button"
                          className="btn-secondary support-action-btn"
                          disabled={alreadySupported || isBusy}
                          onClick={() => handleSupport(c._id)}
                        >
                          {isBusy
                            ? 'Supporting...'
                            : alreadySupported
                              ? `👍 Supported (${c.supportCount ?? 0})`
                              : `👍 Support (${c.supportCount ?? 0})`}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="admin-pagination-bar">
            <span className="admin-muted">
              Page {communityPagination.page} / {communityPagination.totalPages}
            </span>
            <div className="admin-pagination-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={!communityPagination.hasPrevPage || communityLoading}
                onClick={() => setCommunityPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={!communityPagination.hasNextPage || communityLoading}
                onClick={() => setCommunityPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );

  return (
    <div className="dashboard-app-shell">
      {/* Left Sidebar */}
      <aside className="app-sidebar">
        <div>
          <div className="sidebar-brand-row">
            <UrbanResolveLogo />
            <div>
              <div className="brand-title">UrbanResolve AI</div>
              <div className="admin-muted" style={{ fontSize: '11px' }}>Citizen Portal</div>
            </div>
          </div>

          <nav className="sidebar-nav-list" aria-label="Citizen Sidebar Navigation">
            <button type="button" className="sidebar-nav-btn" onClick={onGoHome}>
              <span>🏠</span>
              <span>Home</span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn ${sidebarView === 'overview' ? 'active' : ''}`}
              onClick={() => setSidebarView('overview')}
            >
              <span>📊</span>
              <span>Dashboard Overview</span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn ${sidebarView === 'my-complaints' ? 'active' : ''}`}
              onClick={() => setSidebarView('my-complaints')}
            >
              <span>📋</span>
              <span>My Complaints</span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn ${sidebarView === 'community' ? 'active' : ''}`}
              onClick={() => setSidebarView('community')}
            >
              <span>🏘️</span>
              <span>Community Feed</span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn ${sidebarView === 'profile' ? 'active' : ''}`}
              onClick={() => setSidebarView('profile')}
            >
              <span>👤</span>
              <span>Profile</span>
            </button>
          </nav>

          <div className="sidebar-cta-wrap">
            <button
              type="button"
              className="btn-teal"
              style={{ width: '100%' }}
              onClick={onOpenReport}
            >
              + Report Issue
            </button>
          </div>
        </div>

        <div className="sidebar-user-footer">
          <div className="sidebar-user-row">
            <div className="user-avatar">
              {user.name ? user.name.charAt(0).toUpperCase() : 'C'}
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

      {/* Main Column */}
      <div className="dashboard-main-column">
        <header className="dashboard-topbar">
          <div className="dashboard-topbar-title">
            <h1>Citizen Dashboard</h1>
          </div>

          <div className="dashboard-topbar-right">
            <div className="search-box" style={{ minWidth: '240px' }}>
              <span className="search-icon">🔍</span>
              <input
                type="text"
                placeholder="Search your complaints..."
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

            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                loadComplaints();
                loadCommunityFeed();
              }}
              disabled={isLoading || communityLoading}
            >
              {isLoading || communityLoading ? <span className="spinner-small"></span> : 'Refresh'}
            </button>
          </div>
        </header>

        <div className="dashboard-content-body">
          {/* 3 Summary KPI Cards */}
          <div className="kpi-grid-3">
            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Active Reports</span>
                <span className="kpi-icon">📋</span>
              </div>
              <span className="kpi-count">{activeReportsCount}</span>
              <span className="kpi-hint">{complaints.length} total filed</span>
            </div>

            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Resolved Issues</span>
                <span className="kpi-icon">✓</span>
              </div>
              <span className="kpi-count">{resolvedCount}</span>
              <span className="kpi-hint">Confirmed closed</span>
            </div>

            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Community Supports</span>
                <span className="kpi-icon">👍</span>
              </div>
              <span className="kpi-count">{totalSupportsReceived}</span>
              <span className="kpi-hint">On your submitted reports</span>
            </div>
          </div>

          {supportFeedback && (
            <div className={`auth-alert ${supportFeedback.type === 'success' ? 'success' : 'error'}`}>
              <span>{supportFeedback.message}</span>
            </div>
          )}

          {sidebarView === 'overview' && (
            <div className="citizen-two-col">
              {renderMyComplaintsSection()}
              {renderCommunityFeedSection()}
            </div>
          )}

          {sidebarView === 'my-complaints' && renderMyComplaintsSection()}
          {sidebarView === 'community' && renderCommunityFeedSection()}

          {sidebarView === 'profile' && (
            <div className="card" style={{ maxWidth: '560px' }}>
              <h2 style={{ margin: '0 0 12px', fontSize: '18px' }}>Citizen Profile</h2>
              <div className="complaint-audit-details" style={{ marginTop: 0 }}>
                <div className="audit-row">
                  <span className="audit-label">Name:</span>
                  <span>{user.name}</span>
                </div>
                <div className="audit-row">
                  <span className="audit-label">Email:</span>
                  <span>{user.email}</span>
                </div>
                <div className="audit-row">
                  <span className="audit-label">Role:</span>
                  <span style={{ textTransform: 'capitalize' }}>{user.role}</span>
                </div>
                {(user.id || user._id) && (
                  <div className="audit-row">
                    <span className="audit-label">Account ID:</span>
                    <code>{user.id || user._id}</code>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {withdrawTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="withdraw-modal-title"
          onClick={closeWithdrawDialog}
        >
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 id="withdraw-modal-title">Withdraw Complaint</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={closeWithdrawDialog}
                aria-label="Close withdrawal confirmation"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleConfirmWithdraw} className="modal-form">
              <p className="admin-muted" style={{ marginTop: 0 }}>
                Are you sure you want to withdraw complaint{' '}
                <strong>#{withdrawTarget._id.slice(-6)}</strong> ({withdrawTarget.category || 'Civic Issue'})?
                Withdrawn complaints are removed from active municipal queues while preserving your
                submission record.
              </p>

              {withdrawError && (
                <div className="auth-alert error" style={{ marginBottom: '12px' }}>
                  <span>{withdrawError}</span>
                </div>
              )}

              <div className="form-group">
                <label htmlFor="withdraw-reason">Reason for withdrawal (optional)</label>
                <textarea
                  id="withdraw-reason"
                  rows={3}
                  maxLength={500}
                  placeholder="e.g., Issue was already resolved or reported by mistake"
                  value={withdrawReason}
                  onChange={(e) => setWithdrawReason(e.target.value)}
                  disabled={withdrawBusy}
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={closeWithdrawDialog}
                  disabled={withdrawBusy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-withdraw-confirm"
                  disabled={withdrawBusy}
                >
                  {withdrawBusy ? 'Withdrawing...' : 'Confirm Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {feedbackTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
          onClick={closeFeedbackDialog}
        >
          <div className="modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 id="feedback-modal-title">Rate Complaint Resolution</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={closeFeedbackDialog}
                aria-label="Close feedback dialog"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleConfirmFeedback} className="modal-form">
              <p className="admin-muted" style={{ marginTop: 0 }}>
                Share your feedback for resolved ticket{' '}
                <strong>#{feedbackTarget._id.slice(-6)}</strong> ({feedbackTarget.category || 'Civic Issue'}).
                Submitted ratings cannot be edited later.
              </p>

              {feedbackError && (
                <div className="auth-alert error" style={{ marginBottom: '12px' }}>
                  <span>{feedbackError}</span>
                </div>
              )}

              <div className="form-group">
                <label>Satisfaction Rating *</label>
                <div className="feedback-stars-row" role="radiogroup" aria-label="Rating from 1 to 5 stars">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`star-btn ${feedbackRating >= star ? 'active' : ''}`}
                      onClick={() => setFeedbackRating(star)}
                      disabled={feedbackBusy}
                      aria-label={`${star} star${star > 1 ? 's' : ''}`}
                    >
                      ★
                    </button>
                  ))}
                  <span className="admin-muted" style={{ marginLeft: '8px', fontSize: '13px' }}>
                    {feedbackRating} / 5
                  </span>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="feedback-comment">Comment (optional)</label>
                <textarea
                  id="feedback-comment"
                  rows={3}
                  maxLength={500}
                  placeholder="Share how well the civic issue was resolved..."
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                  disabled={feedbackBusy}
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={closeFeedbackDialog}
                  disabled={feedbackBusy}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-teal"
                  disabled={feedbackBusy}
                >
                  {feedbackBusy ? 'Submitting...' : 'Submit Feedback'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
