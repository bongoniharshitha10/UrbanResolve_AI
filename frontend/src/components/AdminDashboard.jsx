import React, { useState, useEffect, useCallback } from 'react';
import { getAdminAnalytics, getAdminComplaints } from '../services/api';

const STATUS_OPTIONS = ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved'];
const PRIORITY_OPTIONS = ['Critical', 'High', 'Medium', 'Low'];
const DEPARTMENT_OPTIONS = [
  'Roads / Public Works Department',
  'Sanitation Department',
  'Electrical Department',
  'Water Supply / Drainage Department',
  'Traffic & Signage Department',
  'Parks & Horticulture Department',
  'General Municipal Department',
];
const CATEGORY_OPTIONS = [
  'Roads & Footpaths',
  'Garbage & Solid Waste',
  'Street Lighting',
  'Drainage & Water Supply',
  'Traffic & Signage',
  'Parks & Public Spaces',
  'Other',
];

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
                  <div className="admin-breakdown-bar-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminDashboard({ user, onOpenAuth }) {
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
          <div className="restricted-icon">🔒</div>
          <h2>Administrator Access Required</h2>
          <p>
            The Administrator Portal is restricted to authenticated users with the{' '}
            <strong>admin</strong> role.
          </p>
          <div className="restricted-actions">
            <button type="button" className="btn-primary" onClick={onOpenAuth}>
              Sign In as Administrator
            </button>
          </div>
        </div>
      </div>
    );
  }

  const summary = analytics?.summary || {};
  const breakdowns = analytics?.breakdowns || {};
  const totalCount = summary.totalComplaints || 0;

  return (
    <div className="officer-dashboard admin-dashboard">
      <div className="dashboard-welcome-bar">
        <div className="welcome-text">
          <div className="admin-badge-tag">Administrator Control Center</div>
          <h2>Municipal Analytics &amp; Complaint Monitoring</h2>
          <p>
            Signed in as <strong>{user.name}</strong> ({user.email}). Monitor city-wide complaint
            volumes, department routing, priority levels, and resolution performance.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn-secondary refresh-btn"
            onClick={loadDashboardData}
            disabled={isLoading}
          >
            {isLoading ? <span className="spinner-small"></span> : '🔄 Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="auth-alert error">
          <span className="alert-icon">⚠️</span>
          <span>{error}</span>
        </div>
      )}

      {/* Overview KPI Cards */}
      <div className="status-kpi-grid admin-kpi-grid">
        <div className="kpi-card total">
          <div className="kpi-header">
            <span className="kpi-label">Total Complaints</span>
            <span className="kpi-icon">📁</span>
          </div>
          <span className="kpi-count">{summary.totalComplaints ?? 0}</span>
          <span className="kpi-hint">Support votes: {summary.totalSupportCount ?? 0}</span>
        </div>

        <div className="kpi-card reported">
          <div className="kpi-header">
            <span className="kpi-label">Pending</span>
            <span className="kpi-icon">🟡</span>
          </div>
          <span className="kpi-count">{summary.pendingComplaints ?? 0}</span>
          <span className="kpi-hint">Reported / Verified / Assigned</span>
        </div>

        <div className="kpi-card in-progress">
          <div className="kpi-header">
            <span className="kpi-label">In Progress</span>
            <span className="kpi-icon">🟠</span>
          </div>
          <span className="kpi-count">{summary.inProgressComplaints ?? 0}</span>
          <span className="kpi-hint">Active field teams</span>
        </div>

        <div className="kpi-card resolved">
          <div className="kpi-header">
            <span className="kpi-label">Resolved</span>
            <span className="kpi-icon">🟢</span>
          </div>
          <span className="kpi-count">{summary.resolvedComplaints ?? 0}</span>
          <span className="kpi-hint">
            Avg resolution:{' '}
            {summary.averageResolutionHours !== null && summary.averageResolutionHours !== undefined
              ? `${summary.averageResolutionHours} hrs`
              : 'N/A'}
          </span>
        </div>

        <div className="kpi-card assigned">
          <div className="kpi-header">
            <span className="kpi-label">Duplicate Flagged</span>
            <span className="kpi-icon">🔁</span>
          </div>
          <span className="kpi-count">{summary.duplicateFlaggedComplaints ?? 0}</span>
          <span className="kpi-hint">Flagged within 100 m</span>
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

      {/* Filters Bar */}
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

        {/* Monitoring Table */}
        {isLoading ? (
          <div className="loading-state">
            <span className="spinner-small"></span>
            <p>Loading municipal complaints...</p>
          </div>
        ) : complaints.length === 0 ? (
          <div className="empty-state">
            <h3>No Matching Complaints</h3>
            <p>No complaint records match the selected filters.</p>
          </div>
        ) : (
          <>
            <div className="admin-table-wrapper">
              <table className="admin-complaints-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Department</th>
                    <th>Ward / Zone</th>
                    <th>Duplicate</th>
                    <th>Support</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {complaints.map((c) => {
                    const statusKey = (c.status || 'Reported').toLowerCase().replace(/\s+/g, '-');
                    const prio = c.priorityLevel || 'Medium';
                    const prioKey = prio.toLowerCase();
                    return (
                      <tr key={c._id}>
                        <td><code>#{String(c._id).slice(-6)}</code></td>
                        <td>{c.category || 'Uncategorized'}</td>
                        <td>
                          <span className={`status-pill status-${statusKey}`}>
                            {c.status || 'Reported'}
                          </span>
                        </td>
                        <td>
                          <span className={`severity-pill severity-${prioKey}`}>
                            {prio}{typeof c.priorityScore === 'number' ? ` (${c.priorityScore})` : ''}
                          </span>
                        </td>
                        <td>{c.department || 'Unassigned'}</td>
                        <td>{c.ward || 'Unassigned'} / {c.zone || 'Unassigned'}</td>
                        <td>
                          {c.duplicateCheck?.isDuplicate ? (
                            <span className="admin-dup-badge">Flagged</span>
                          ) : (
                            <span className="admin-muted">No</span>
                          )}
                        </td>
                        <td>{c.supportCount ?? 0}</td>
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
  );
}
