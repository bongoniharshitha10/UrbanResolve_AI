import React, { useState, useEffect, useCallback } from 'react';
import {
  getAdminUsers,
  updateAdminUserStatus,
  getAdminOfficers,
  createAdminOfficer,
  updateAdminOfficer,
  getAdminDepartments,
  createAdminDepartment,
  updateAdminDepartment,
  deleteAdminDepartment,
  reassignAdminComplaint,
} from '../services/api';

const MANAGEMENT_TABS = [
  { key: 'users', label: 'Users' },
  { key: 'officers', label: 'Officers' },
  { key: 'departments', label: 'Departments' },
  { key: 'reassign', label: 'Complaint Reassignment' },
];

export default function AdminManagementSection({
  currentUser,
  complaints = [],
  categoryOptions = [],
  onComplaintUpdated,
}) {
  const [subTab, setSubTab] = useState('users');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // Users state
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userActiveFilter, setUserActiveFilter] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);

  // Officers state
  const [officers, setOfficers] = useState([]);
  const [newOfficer, setNewOfficer] = useState({ name: '', email: '', password: '', phone: '' });
  const [editingOfficer, setEditingOfficer] = useState(null);

  // Departments state
  const [departments, setDepartments] = useState([]);
  const [newDept, setNewDept] = useState({ name: '', description: '', categories: [] });
  const [editingDept, setEditingDept] = useState(null);

  // Reassignment state
  const [reassignForm, setReassignForm] = useState({
    complaintId: '',
    officerId: '',
    assignedTeamName: '',
    assignedTeamId: '',
    department: '',
  });

  const currentAdminId = currentUser?.id || currentUser?._id;

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminUsers({
        q: userSearch,
        role: userRoleFilter,
        isActive: userActiveFilter,
        limit: 50,
      });
      setUsers(Array.isArray(res?.users) ? res.users : []);
    } catch (err) {
      setError(err.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [userSearch, userRoleFilter, userActiveFilter]);

  const loadOfficers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminOfficers();
      setOfficers(Array.isArray(res?.officers) ? res.officers : []);
    } catch (err) {
      setError(err.message || 'Failed to load officers.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminDepartments();
      setDepartments(Array.isArray(res?.departments) ? res.departments : []);
    } catch (err) {
      setError(err.message || 'Failed to load departments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'users') {
      loadUsers();
    } else if (subTab === 'officers') {
      loadOfficers();
    } else if (subTab === 'departments') {
      loadDepartments();
    } else if (subTab === 'reassign') {
      loadOfficers();
      loadDepartments();
    }
  }, [subTab, loadUsers, loadOfficers, loadDepartments]);

  const handleToggleUserStatus = async (userObj) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await updateAdminUserStatus(userObj._id, !userObj.isActive);
      setSuccess(res?.message || 'Account status updated.');
      setUsers((prev) => prev.map((u) => (u._id === userObj._id ? res.user : u)));
      if (selectedUser?._id === userObj._id) setSelectedUser(res.user);
    } catch (err) {
      setError(err.message || 'Unable to update user status.');
    }
  };

  const handleCreateOfficer = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await createAdminOfficer(newOfficer);
      setSuccess(res?.message || 'Officer created.');
      setNewOfficer({ name: '', email: '', password: '', phone: '' });
      await loadOfficers();
    } catch (err) {
      setError(err.message || 'Failed to create officer.');
    }
  };

  const handleSaveOfficerEdit = async (e) => {
    e.preventDefault();
    if (!editingOfficer) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await updateAdminOfficer(editingOfficer._id, {
        name: editingOfficer.name,
        phone: editingOfficer.phone || '',
        isActive: editingOfficer.isActive,
      });
      setSuccess(res?.message || 'Officer updated.');
      setEditingOfficer(null);
      await loadOfficers();
    } catch (err) {
      setError(err.message || 'Failed to update officer.');
    }
  };

  const handleToggleOfficerStatus = async (off) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await updateAdminOfficer(off._id, { isActive: !off.isActive });
      setSuccess(res?.message || 'Officer status updated.');
      await loadOfficers();
    } catch (err) {
      setError(err.message || 'Failed to update officer status.');
    }
  };

  const toggleCategory = (list, cat) =>
    list.includes(cat) ? list.filter((c) => c !== cat) : [...list, cat];

  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await createAdminDepartment(newDept);
      setSuccess(res?.message || 'Department created.');
      setNewDept({ name: '', description: '', categories: [] });
      await loadDepartments();
    } catch (err) {
      setError(err.message || 'Failed to create department.');
    }
  };

  const handleSaveDeptEdit = async (e) => {
    e.preventDefault();
    if (!editingDept) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await updateAdminDepartment(editingDept._id, {
        name: editingDept.name,
        description: editingDept.description,
        categories: editingDept.categories,
        isActive: editingDept.isActive,
      });
      setSuccess(res?.message || 'Department updated.');
      setEditingDept(null);
      await loadDepartments();
    } catch (err) {
      setError(err.message || 'Failed to update department.');
    }
  };

  const handleDeleteDepartment = async (dept) => {
    setError(null);
    setSuccess(null);
    try {
      const res = await deleteAdminDepartment(dept._id);
      setSuccess(res?.message || 'Department deleted.');
      await loadDepartments();
    } catch (err) {
      setError(err.message || 'Failed to delete department.');
    }
  };

  const handleReassignSubmit = async (e) => {
    e.preventDefault();
    if (!reassignForm.complaintId) {
      setError('Please select a complaint to reassign.');
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      const res = await reassignAdminComplaint(reassignForm.complaintId, {
        officerId: reassignForm.officerId || undefined,
        assignedTeamName: reassignForm.assignedTeamName || undefined,
        assignedTeamId: reassignForm.assignedTeamId || undefined,
        department: reassignForm.department || undefined,
      });
      setSuccess(res?.message || 'Complaint reassigned successfully.');
      setReassignForm({
        complaintId: '',
        officerId: '',
        assignedTeamName: '',
        assignedTeamId: '',
        department: '',
      });
      if (typeof onComplaintUpdated === 'function') {
        onComplaintUpdated();
      }
    } catch (err) {
      setError(err.message || 'Failed to reassign complaint.');
    }
  };

  const activeOfficers = officers.filter((o) => o.isActive !== false);
  const reassignableComplaints = complaints.filter(
    (c) => c.status !== 'Resolved' && c.status !== 'Withdrawn'
  );

  return (
    <section className="card admin-management-section" aria-label="Admin Management">
      <div className="admin-filters-header">
        <div>
          <h3 style={{ margin: '0 0 2px' }}>Administration &amp; Management</h3>
          <p className="admin-muted" style={{ margin: 0, fontSize: '12.5px' }}>
            Manage citizen &amp; officer accounts, municipal departments, and complaint assignments.
          </p>
        </div>

        <div className="pill-filter-group">
          {MANAGEMENT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`pill-filter-btn ${subTab === t.key ? 'active' : ''}`}
              onClick={() => {
                setSubTab(t.key);
                setError(null);
                setSuccess(null);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="auth-alert error" style={{ marginTop: '12px' }}>
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="auth-alert success" style={{ marginTop: '12px' }}>
          <span>{success}</span>
        </div>
      )}

      {/* USERS TAB */}
      {subTab === 'users' && (
        <div style={{ marginTop: '14px' }}>
          <div className="admin-filters-grid">
            <input
              type="text"
              placeholder="Search by name or email..."
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              aria-label="Search users"
            />
            <select
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
              aria-label="Filter users by role"
            >
              <option value="">All Roles</option>
              <option value="citizen">Citizen</option>
              <option value="officer">Officer</option>
              <option value="admin">Admin</option>
            </select>
            <select
              value={userActiveFilter}
              onChange={(e) => setUserActiveFilter(e.target.value)}
              aria-label="Filter users by status"
            >
              <option value="">All Account States</option>
              <option value="true">Active Only</option>
              <option value="false">Deactivated Only</option>
            </select>
          </div>

          {loading ? (
            <div className="loading-state">
              <div className="loading-spinner-large"></div>
              <p>Loading users...</p>
            </div>
          ) : users.length === 0 ? (
            <div className="empty-state">
              <h4>No Matching Accounts</h4>
              <p className="admin-muted">Adjust your search or filter criteria.</p>
            </div>
          ) : (
            <div className="admin-table-wrapper" style={{ marginTop: '12px' }}>
              <table className="admin-complaints-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Verified</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const isSelf = String(u._id) === String(currentAdminId);
                    return (
                      <tr key={u._id}>
                        <td>{u.name}</td>
                        <td>{u.email}</td>
                        <td style={{ textTransform: 'capitalize' }}>{u.role}</td>
                        <td>
                          <span
                            className={`status-pill ${
                              u.isActive ? 'status-resolved' : 'status-withdrawn'
                            }`}
                          >
                            {u.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td>{u.isEmailVerified ? 'Yes' : 'Pending'}</td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              onClick={() => setSelectedUser(u)}
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              className={u.isActive ? 'btn-withdraw' : 'btn-secondary'}
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              disabled={isSelf && u.isActive}
                              title={isSelf ? 'Cannot deactivate your own admin account' : ''}
                              onClick={() => handleToggleUserStatus(u)}
                            >
                              {u.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedUser && (
            <div className="admin-detail-drawer">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Account Details: {selectedUser.name}</strong>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '3px 8px', fontSize: '12px' }}
                  onClick={() => setSelectedUser(null)}
                >
                  Close
                </button>
              </div>
              <div className="admin-muted" style={{ fontSize: '12.5px', marginTop: '6px' }}>
                ID: <code>{selectedUser._id}</code> • Email: {selectedUser.email} • Role:{' '}
                {selectedUser.role} • Phone: {selectedUser.phone || 'N/A'} • Status:{' '}
                {selectedUser.isActive ? 'Active' : 'Deactivated'}
              </div>
            </div>
          )}
        </div>
      )}

      {/* OFFICERS TAB */}
      {subTab === 'officers' && (
        <div className="admin-mgmt-grid" style={{ marginTop: '14px' }}>
          <form onSubmit={handleCreateOfficer} className="admin-mgmt-form-card">
            <h4 style={{ margin: '0 0 10px' }}>Create Officer Account</h4>
            <div className="form-group">
              <label htmlFor="off-name">Full Name *</label>
              <input
                id="off-name"
                type="text"
                required
                value={newOfficer.name}
                onChange={(e) => setNewOfficer((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label htmlFor="off-email">Official Email *</label>
              <input
                id="off-email"
                type="email"
                required
                value={newOfficer.email}
                onChange={(e) => setNewOfficer((p) => ({ ...p, email: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label htmlFor="off-pass">Password (min 6 chars) *</label>
              <input
                id="off-pass"
                type="password"
                minLength={6}
                required
                value={newOfficer.password}
                onChange={(e) => setNewOfficer((p) => ({ ...p, password: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label htmlFor="off-phone">Phone (optional)</label>
              <input
                id="off-phone"
                type="tel"
                value={newOfficer.phone}
                onChange={(e) => setNewOfficer((p) => ({ ...p, phone: e.target.value }))}
              />
            </div>
            <button type="submit" className="btn-teal" style={{ width: '100%' }}>
              Create Officer
            </button>
          </form>

          <div>
            {loading ? (
              <div className="loading-state">
                <div className="loading-spinner-large"></div>
                <p>Loading officers...</p>
              </div>
            ) : officers.length === 0 ? (
              <div className="empty-state">
                <h4>No Officers Found</h4>
              </div>
            ) : (
              <div className="admin-table-wrapper">
                <table className="admin-complaints-table">
                  <thead>
                    <tr>
                      <th>Officer</th>
                      <th>Status</th>
                      <th>Workload</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {officers.map((off) => (
                      <tr key={off._id}>
                        <td>
                          <div><strong>{off.name}</strong></div>
                          <div className="admin-muted" style={{ fontSize: '12px' }}>{off.email}</div>
                        </td>
                        <td>
                          <span
                            className={`status-pill ${
                              off.isActive ? 'status-resolved' : 'status-withdrawn'
                            }`}
                          >
                            {off.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td style={{ fontSize: '12.5px' }}>
                          Active: <strong>{off.workload?.activeAssigned ?? 0}</strong> • Resolved:{' '}
                          <strong>{off.workload?.resolvedCount ?? 0}</strong>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              onClick={() => setEditingOfficer({ ...off })}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className={off.isActive ? 'btn-withdraw' : 'btn-secondary'}
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              onClick={() => handleToggleOfficerStatus(off)}
                            >
                              {off.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {editingOfficer && (
              <form onSubmit={handleSaveOfficerEdit} className="admin-detail-drawer" style={{ marginTop: '12px' }}>
                <strong>Edit Officer: {editingOfficer.email}</strong>
                <div className="admin-filters-grid" style={{ marginTop: '8px' }}>
                  <input
                    type="text"
                    required
                    value={editingOfficer.name}
                    onChange={(e) => setEditingOfficer((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Officer name"
                  />
                  <input
                    type="tel"
                    value={editingOfficer.phone || ''}
                    onChange={(e) => setEditingOfficer((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="Phone"
                  />
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <button type="submit" className="btn-teal">Save</button>
                  <button type="button" className="btn-secondary" onClick={() => setEditingOfficer(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* DEPARTMENTS TAB */}
      {subTab === 'departments' && (
        <div className="admin-mgmt-grid" style={{ marginTop: '14px' }}>
          <form onSubmit={handleCreateDepartment} className="admin-mgmt-form-card">
            <h4 style={{ margin: '0 0 10px' }}>Add Municipal Department</h4>
            <div className="form-group">
              <label htmlFor="dept-name">Department Name *</label>
              <input
                id="dept-name"
                type="text"
                required
                value={newDept.name}
                onChange={(e) => setNewDept((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label htmlFor="dept-desc">Description</label>
              <textarea
                id="dept-desc"
                rows={2}
                value={newDept.description}
                onChange={(e) => setNewDept((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
            <div className="form-group">
              <label>Handled Categories</label>
              <div className="dept-category-chips">
                {categoryOptions.map((cat) => (
                  <label key={cat} className="dept-chip-label">
                    <input
                      type="checkbox"
                      checked={newDept.categories.includes(cat)}
                      onChange={() =>
                        setNewDept((p) => ({ ...p, categories: toggleCategory(p.categories, cat) }))
                      }
                    />
                    <span>{cat}</span>
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" className="btn-teal" style={{ width: '100%' }}>
              Create Department
            </button>
          </form>

          <div>
            {loading ? (
              <div className="loading-state">
                <div className="loading-spinner-large"></div>
                <p>Loading departments...</p>
              </div>
            ) : departments.length === 0 ? (
              <div className="empty-state">
                <h4>No Departments Configured</h4>
              </div>
            ) : (
              <div className="admin-table-wrapper">
                <table className="admin-complaints-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Categories</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => (
                      <tr key={d._id}>
                        <td>
                          <div><strong>{d.name}</strong></div>
                          <div className="admin-muted" style={{ fontSize: '12px' }}>{d.description}</div>
                        </td>
                        <td style={{ fontSize: '12px' }}>
                          {Array.isArray(d.categories) && d.categories.length > 0
                            ? d.categories.join(', ')
                            : 'None'}
                        </td>
                        <td>
                          <span
                            className={`status-pill ${
                              d.isActive ? 'status-resolved' : 'status-withdrawn'
                            }`}
                          >
                            {d.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              onClick={() => setEditingDept({ ...d, categories: d.categories || [] })}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-withdraw"
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              onClick={() => handleDeleteDepartment(d)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {editingDept && (
              <form onSubmit={handleSaveDeptEdit} className="admin-detail-drawer" style={{ marginTop: '12px' }}>
                <strong>Edit Department: {editingDept.name}</strong>
                <div className="admin-filters-grid" style={{ marginTop: '8px' }}>
                  <input
                    type="text"
                    required
                    value={editingDept.name}
                    onChange={(e) => setEditingDept((p) => ({ ...p, name: e.target.value }))}
                  />
                  <input
                    type="text"
                    value={editingDept.description || ''}
                    onChange={(e) => setEditingDept((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Description"
                  />
                  <select
                    value={editingDept.isActive ? 'true' : 'false'}
                    onChange={(e) =>
                      setEditingDept((p) => ({ ...p, isActive: e.target.value === 'true' }))
                    }
                  >
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                </div>
                <div className="dept-category-chips" style={{ marginTop: '8px' }}>
                  {categoryOptions.map((cat) => (
                    <label key={cat} className="dept-chip-label">
                      <input
                        type="checkbox"
                        checked={editingDept.categories.includes(cat)}
                        onChange={() =>
                          setEditingDept((p) => ({
                            ...p,
                            categories: toggleCategory(p.categories, cat),
                          }))
                        }
                      />
                      <span>{cat}</span>
                    </label>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <button type="submit" className="btn-teal">Save</button>
                  <button type="button" className="btn-secondary" onClick={() => setEditingDept(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* REASSIGNMENT TAB */}
      {subTab === 'reassign' && (
        <form onSubmit={handleReassignSubmit} style={{ marginTop: '14px' }}>
          <div className="admin-filters-grid">
            <select
              value={reassignForm.complaintId}
              onChange={(e) => {
                const cid = e.target.value;
                const found = reassignableComplaints.find((c) => c._id === cid);
                setReassignForm((p) => ({
                  ...p,
                  complaintId: cid,
                  assignedTeamName: found?.assignedTeamName || '',
                  department: found?.department || '',
                }));
              }}
              aria-label="Select complaint to reassign"
              required
            >
              <option value="">Select Active Complaint...</option>
              {reassignableComplaints.map((c) => (
                <option key={c._id} value={c._id}>
                  #{String(c._id).slice(-6)} — {c.category || 'Civic'} ({c.status}) [Current:{' '}
                  {c.assignedTeamName || 'Unassigned'}]
                </option>
              ))}
            </select>

            <select
              value={reassignForm.officerId}
              onChange={(e) => setReassignForm((p) => ({ ...p, officerId: e.target.value }))}
              aria-label="Select active officer"
            >
              <option value="">Select Active Officer (optional)...</option>
              {activeOfficers.map((off) => (
                <option key={off._id} value={off._id}>
                  {off.name} ({off.email})
                </option>
              ))}
            </select>

            <input
              type="text"
              placeholder="Assigned Team Name"
              value={reassignForm.assignedTeamName}
              onChange={(e) =>
                setReassignForm((p) => ({ ...p, assignedTeamName: e.target.value }))
              }
            />

            <select
              value={reassignForm.department}
              onChange={(e) => setReassignForm((p) => ({ ...p, department: e.target.value }))}
              aria-label="Select department"
            >
              <option value="">Keep Current Department</option>
              {departments
                .filter((d) => d.isActive !== false)
                .map((d) => (
                  <option key={d._id} value={d.name}>
                    {d.name}
                  </option>
                ))}
            </select>
          </div>
          <div style={{ marginTop: '12px' }}>
            <button type="submit" className="btn-teal">
              Reassign Complaint
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
