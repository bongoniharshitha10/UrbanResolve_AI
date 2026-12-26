import React, { useState, useEffect, useCallback } from 'react';
import { getAdminAnalytics, getAdminComplaints } from '../services/api';
import { UrbanResolveLogo } from './Navbar';
import AdminComplaintMap from './AdminComplaintMap';
import AdminManagementSection from './AdminManagementSection';

const STATUS_OPTIONS = ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved', 'Withdrawn'];
const PRIORITY_OPTIONS = ['Critical', 'High', 'Medium', 'Low'];
const DEPARTMENT_OPTIONS = [
  'Roads / Public Works Department',
  'Sanitation Department',
  'Water Supply Department',
  'Electrical Department',
  'Drainage Maintenance Department',
  'Water Supply / Drainage Department',
  'Traffic & Signage Department',
  'Parks & Horticulture Department',
  'General Municipal Department',
];
const CATEGORY_OPTIONS = [
  'Road Damage',
  'Garbage',
  'Water Leakage',
  'Streetlight',
  'Drainage',
  'Roads & Footpaths',
  'Garbage & Solid Waste',
  'Street Lighting',
  'Drainage & Water Supply',
  'Traffic & Signage',
  'Parks & Public Spaces',
  'Other',
];

const ALLOWED_AI_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);

const formatAiIssueLabel = (issue) => {
  if (typeof issue !== 'string' || !issue.trim()) return null;
  return issue
    .trim()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

const formatAiConfidence = (confidence) => {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return null;
  const pct = confidence <= 1 ? confidence * 100 : confidence;
  return `${pct.toFixed(1)}%`;
};

function BreakdownCard({ title, items, total }) {
  const safeTotal = total > 0 ? total : 1;
  return (
    <div className="card admin-breakdown-card">
      <h3>{title}</h3>
      {!items || items.length === 0 ? (
        <p className="admin-muted">No records available yet.</p>
      ) : (
        <div className="admin-breakdown-list">
          {items.map((item) => {
            const pct = Math.min(100, Math.round(((item.count || 0) / safeTotal) * 100));
            return (
              <div key={item.label} className="admin-breakdown-row">
                <div className="admin-breakdown-label-row">
                  <span>{item.label}</span>
                  <strong>{item.count}</strong>
                </div>
                <div className="admin-breakdown-bar-bg">
                  <div
                    className="admin-breakdown-bar-fill"
                    style={{ width: `${pct}%`, background: 'var(--teal)' }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminDashboard({
  user,
  onOpenAuth,
  onGoHome,
  onLogout,
}) {
  const isAdmin = user && user.role === 'admin';

  const [analytics, setAnalytics] = useState(null);
  const [complaints, setComplaints] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  const [filters, setFilters] = useState({
    status: '',
    department: '',
    priorityLevel: '',
    category: '',
    isDuplicate: '',
    startDate: '',
    endDate: '',
    sort: 'newest',
  });
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadDashboardData = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoading(true);
    setError(null);
    try {
      const [analyticsRes, listRes] = await Promise.all([
        getAdminAnalytics(),
        getAdminComplaints({ ...filters, page, limit: 10 }),
      ]);
      setAnalytics(analyticsRes);
      setComplaints(listRes?.complaints || []);
      if (listRes?.pagination) {
        setPagination(listRes.pagination);
      }
    } catch (err) {
      setError(err.message || 'Failed to load administrator dashboard data.');
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, filters, page]);

  useEffect(() => {
    if (isAdmin) {
      loadDashboardData();
    }
  }, [isAdmin, loadDashboardData]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
    setPage(1);
  };

  const handleResetFilters = () => {
    setFilters({
      status: '',
      department: '',
      priorityLevel: '',
      category: '',
      isDuplicate: '',
      startDate: '',
      endDate: '',
      sort: 'newest',
    });
    setPage(1);
  };

  if (!isAdmin) {
    return (
      <div className="officer-restricted-view">
        <div className="card restricted-card">
          <h2>Administrator Access Required</h2>
          <p className="admin-muted">
            The Administrator Portal is restricted to authenticated users with the{' '}
            <strong>admin</strong> role.
          </p>
          <button type="button" className="btn-teal" onClick={onOpenAuth} style={{ marginTop: '12px' }}>
            Sign In as Administrator
          </button>
        </div>
      </div>
    );
  }

  const summary = analytics?.summary || {};
  const breakdowns = analytics?.breakdowns || {};
  const totalCount = summary.totalComplaints || 0;

  return (
    <div className="dashboard-app-shell">
      <aside className="app-sidebar">
        <div>
          <div className="sidebar-brand-row">
            <UrbanResolveLogo />
            <div>
              <div className="brand-title">UrbanResolve AI</div>
              <div className="admin-muted" style={{ fontSize: '11px' }}>Admin Portal</div>
            </div>
          </div>

          <nav className="sidebar-nav-list" aria-label="Admin Sidebar Navigation">
            <button type="button" className="sidebar-nav-btn" onClick={onGoHome}>
              <span>🏠</span>
              <span>Home</span>
            </button>
            <button type="button" className="sidebar-nav-btn active">
              <span>📊</span>
              <span>Analytics &amp; Monitoring</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-user-footer">
          <div className="sidebar-user-row">
            <div className="user-avatar">
              {user.name ? user.name.charAt(0).toUpperCase() : 'A'}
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
            <h1>Administrator Dashboard</h1>
          </div>

          <div className="dashboard-topbar-right">
            <button
              type="button"
              className="btn-secondary"
              onClick={loadDashboardData}
              disabled={isLoading}
            >
              {isLoading ? <span className="spinner-small"></span> : 'Refresh Analytics'}
            </button>
          </div>
        </header>

        <div className="dashboard-content-body">
          {error && (
            <div className="auth-alert error">
              <span>{error}</span>
            </div>
          )}

          {/* 4-Column Overview KPI Cards */}
          <div className="kpi-grid-4">
            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Total Complaints</span>
                <span className="kpi-icon">📁</span>
              </div>
              <span className="kpi-count">{summary.totalComplaints ?? 0}</span>
              <span className="kpi-hint">
                Supports: {summary.totalSupportCount ?? 0} • Duplicates:{' '}
                {summary.duplicateFlaggedComplaints ?? 0}
              </span>
            </div>

            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Active Complaints</span>
                <span className="kpi-icon">🔄</span>
              </div>
              <span className="kpi-count">
                {(summary.pendingComplaints ?? 0) + (summary.inProgressComplaints ?? 0)}
              </span>
              <span className="kpi-hint">{summary.inProgressComplaints ?? 0} in progress</span>
            </div>

            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Resolved Complaints</span>
                <span className="kpi-icon">✓</span>
              </div>
              <span className="kpi-count">{summary.resolvedComplaints ?? 0}</span>
              <span className="kpi-hint">
                Avg resolution:{' '}
                {summary.averageResolutionHours !== null &&
                  summary.averageResolutionHours !== undefined
                  ? `${summary.averageResolutionHours} hrs`
                  : 'N/A'}
              </span>
            </div>

            <div className="kpi-card">
              <div className="kpi-header">
                <span className="kpi-label">Pending Complaints</span>
                <span className="kpi-icon">⏳</span>
              </div>
              <span className="kpi-count">{summary.pendingComplaints ?? 0}</span>
              <span className="kpi-hint">Reported, Verified &amp; Assigned</span>
            </div>
          </div>

          {/* Analytics Breakdowns */}
          <div className="admin-analytics-grid">
            <BreakdownCard title="Complaints by Status" items={breakdowns.byStatus} total={totalCount} />
            <BreakdownCard
              title="Complaints by Department"
              items={breakdowns.byDepartment}
              total={totalCount}
            />
            <BreakdownCard
              title="Complaints by Priority"
              items={breakdowns.byPriority}
              total={totalCount}
            />
            <BreakdownCard
              title="Complaints by Category"
              items={breakdowns.byCategory}
              total={totalCount}
            />
          </div>

          {/* Interactive Complaint Location Map */}
          <AdminComplaintMap
            statusOptions={STATUS_OPTIONS}
            departmentOptions={DEPARTMENT_OPTIONS}
            categoryOptions={CATEGORY_OPTIONS}
          />

          {/* Admin User, Officer, Department & Reassignment Management */}
          <AdminManagementSection
            currentUser={user}
            complaints={complaints}
            categoryOptions={CATEGORY_OPTIONS}
            onComplaintUpdated={loadDashboardData}
          />

          {/* Filters & Monitoring Table */}
          <div className="card admin-filters-card">
            <div className="admin-filters-header">
              <h3>Complaint Monitoring</h3>
              <button type="button" className="btn-secondary" onClick={handleResetFilters}>
                Reset Filters
              </button>
            </div>

            <div className="admin-filters-grid">
              <select name="status" value={filters.status} onChange={handleFilterChange} aria-label="Filter by status">
                <option value="">All Statuses</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>

              <select name="department" value={filters.department} onChange={handleFilterChange} aria-label="Filter by department">
                <option value="">All Departments</option>
                {DEPARTMENT_OPTIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select name="priorityLevel" value={filters.priorityLevel} onChange={handleFilterChange} aria-label="Filter by priority">
                <option value="">All Priorities</option>
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>

              <select name="category" value={filters.category} onChange={handleFilterChange} aria-label="Filter by category">
                <option value="">All Categories</option>
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <select name="isDuplicate" value={filters.isDuplicate} onChange={handleFilterChange} aria-label="Filter by duplicate flag">
                <option value="">All Duplicate States</option>
                <option value="true">Duplicate Flagged Only</option>
                <option value="false">Non-Duplicate Only</option>
              </select>

              <select name="sort" value={filters.sort} onChange={handleFilterChange} aria-label="Sort complaints">
                <option value="newest">Sort: Newest First</option>
                <option value="priority">Sort: Highest Priority</option>
                <option value="oldest">Sort: Oldest First</option>
              </select>

              <input
                type="date"
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
                aria-label="Start date"
              />

              <input
                type="date"
                name="endDate"
                value={filters.endDate}
                onChange={handleFilterChange}
                aria-label="End date"
              />
            </div>

            {isLoading ? (
              <div className="loading-state">
                <div className="loading-spinner-large"></div>
                <p>Loading municipal complaints...</p>
              </div>
            ) : complaints.length === 0 ? (
              <div className="empty-state">
                <h3>No Matching Complaints</h3>
                <p className="admin-muted">No complaint records match the selected filters.</p>
              </div>
            ) : (
              <>
                <div className="admin-table-wrapper">
                  <table className="admin-complaints-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Category</th>
                        <th>AI Detection</th>
                        <th>Status</th>
                        <th>Priority</th>
                        <th>Department</th>
                        <th>Ward / Zone</th>
                        <th>Duplicate</th>
                        <th>Support</th>
                        <th>Feedback</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {complaints.map((c) => {
                        const statusKey = (c.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
                        const prio = c.priorityLevel || 'Medium';
                        const prioKey = prio.toLowerCase();
                        const ai = c.aiDetection;
                        const detections = Array.isArray(ai?.detections) ? ai.detections : [];
                        const topDet = detections.length > 0 ? detections[0] : null;
                        const detectedLabel = formatAiIssueLabel(
                          ai?.primaryIssue || ai?.detectedObject || topDet?.className
                        );
                        const confidenceText = formatAiConfidence(
                          typeof ai?.confidence === 'number' ? ai.confidence : topDet?.confidence
                        );
                        const aiSev = typeof c.aiSeverity === 'string' ? c.aiSeverity : null;
                        const aiSevKey =
                          aiSev && ALLOWED_AI_SEVERITIES.has(aiSev.toLowerCase())
                            ? aiSev.toLowerCase()
                            : null;
                        const isDetected = ai?.supportsCivicDetection === true && Boolean(detectedLabel);
                        const isNoIssue =
                          !isDetected &&
                          (c.aiAnalysisStatus === 'no_issue_detected' ||
                            ai?.supportsCivicDetection === true);
                        const isUnsupported =
                          !isDetected && !isNoIssue && c.aiAnalysisStatus === 'unsupported_model';

                        return (
                          <tr key={c._id}>
                            <td><code>#{String(c._id).slice(-6)}</code></td>
                            <td>{c.category || 'Uncategorized'}</td>
                            <td>
                              {isDetected ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <span style={{ fontWeight: 600 }}>
                                    {detectedLabel}
                                    {confidenceText ? ` (${confidenceText})` : ''}
                                  </span>
                                  {aiSev && aiSevKey && (
                                    <span className={`severity-pill severity-${aiSevKey}`}>
                                      {aiSev}
                                    </span>
                                  )}
                                </div>
                              ) : isNoIssue ? (
                                <span className="ai-status-pill ai-status-none">
                                  No Issue Detected
                                </span>
                              ) : isUnsupported ? (
                                <span className="ai-status-pill ai-status-unavailable">
                                  Unsupported Model
                                </span>
                              ) : (
                                <span className="ai-status-pill ai-status-unavailable">
                                  AI Analysis Unavailable
                                </span>
                              )}
                            </td>
                            <td>
                              <span className={`status-pill status-${statusKey}`}>
                                {c.status || 'Reported'}
                              </span>
                            </td>
                            <td>
                              <span className={`severity-pill severity-${prioKey}`}>
                                {prio}
                                {typeof c.priorityScore === 'number' ? ` (${c.priorityScore})` : ''}
                              </span>
                            </td>
                            <td>{c.department || 'Unassigned'}</td>
                            <td>{c.ward || 'Unassigned'} / {c.zone || 'Unassigned'}</td>
                            <td>
                              {c.duplicateCheck?.isDuplicate ? (
                                <span className="duplicate-flag-pill">Flagged</span>
                              ) : (
                                <span className="admin-muted">No</span>
                              )}
                            </td>
                            <td>{c.supportCount ?? 0}</td>
                            <td>
                              {c.feedback?.rating ? (
                                <span
                                  className="feedback-stars"
                                  title={c.feedback.comment || `Rated ${c.feedback.rating}/5`}
                                >
                                  ★ {c.feedback.rating}/5
                                </span>
                              ) : (
                                <span className="admin-muted">—</span>
                              )}
                            </td>
                            <td>{c.createdAt ? new Date(c.createdAt).toLocaleDateString() : 'N/A'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="admin-pagination-bar">
                  <span className="admin-muted">
                    Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                  </span>
                  <div className="admin-pagination-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={!pagination.hasPrevPage || isLoading}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={!pagination.hasNextPage || isLoading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
