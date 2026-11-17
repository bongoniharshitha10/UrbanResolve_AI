import React, { useState, useEffect } from 'react';
import { assignComplaint, getFieldStaffList } from '../services/api';

export default function AssignStaffModal({ isOpen, onClose, complaint, onAssignSuccess }) {
  const [assignedTo, setAssignedTo] = useState('');
  const [staffList, setStaffList] = useState([]);
  const [isLoadingStaff, setIsLoadingStaff] = useState(false);
  const [staffError, setStaffError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Fetch eligible field staff list when modal opens
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    setIsLoadingStaff(true);
    setStaffError(null);
    setAssignedTo('');

    getFieldStaffList()
      .then((data) => {
        if (!isMounted) return;
        setStaffList(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!isMounted) return;
        setStaffError(err.message || 'Failed to load eligible field staff list.');
      })
      .finally(() => {
        if (isMounted) setIsLoadingStaff(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!isOpen || !complaint) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const trimmedId = assignedTo.trim();

    if (!trimmedId) {
      setError('Please select an eligible field staff member from the dropdown.');
      return;
    }

    setIsSubmitting(true);

    try {
      const updatedComplaint = await assignComplaint(complaint._id, trimmedId);
      onAssignSuccess(updatedComplaint);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to assign complaint to field staff.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-container assign-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <span className="modal-icon">👷</span>
            <h2>Dispatch Field Staff</h2>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ✕
          </button>
        </div>

        {/* Target Complaint Summary */}
        <div className="assign-complaint-summary">
          <div className="summary-row">
            <span className="summary-label">Complaint ID:</span>
            <code>{complaint._id}</code>
          </div>
          <div className="summary-row">
            <span className="summary-label">Category:</span>
            <span className="category-pill">{complaint.category || 'General Civic'}</span>
            <span className={`status-pill status-${(complaint.status || '').toLowerCase().replace(/\s+/g, '-')}`}>
              {complaint.status}
            </span>
          </div>
          <div className="summary-desc">
            <p>"{complaint.description}"</p>
          </div>
        </div>

        {/* Informational Guidance */}
        <div className="field-staff-notice">
          <span className="notice-icon">🛡️</span>
          <div className="notice-text">
            <strong>Authorized Field Staff Directory:</strong>
            <p>
              The directory below lists active municipal personnel with the <code>field_staff</code> role.
              Assigning a staff member transitions the incident to <strong>Assigned</strong> and dispatches it
              to their operational queue.
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {(error || staffError) && (
          <div className="auth-alert error">
            <span className="alert-icon">⚠️</span>
            <span>{error || staffError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="assign-form">
          <div className="form-group">
            <label htmlFor="select-field-staff">Select Field Staff Member *</label>

            {isLoadingStaff ? (
              <div className="loading-select-state">
                <span className="spinner-small"></span>
                <span>Loading authorized field staff directory...</span>
              </div>
            ) : staffList.length === 0 ? (
              <div className="no-staff-warning">
                <span>⚠️ No eligible field staff members found. Provision a field staff account before assigning.</span>
              </div>
            ) : (
              <select
                id="select-field-staff"
                value={assignedTo}
                onChange={(e) => {
                  setAssignedTo(e.target.value);
                  if (error) setError(null);
                }}
                disabled={isSubmitting}
                required
              >
                <option value="">-- Choose Field Staff Member ({staffList.length} Available) --</option>
                {staffList.map((staff) => (
                  <option key={staff._id} value={staff._id}>
                    {staff.name} — {staff.email} {staff.phone ? `(${staff.phone})` : ''}
                  </option>
                ))}
              </select>
            )}
            <span className="form-hint">
              Selected staff technician will receive this work order in their Field Staff Dashboard.
            </span>
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting || isLoadingStaff || staffList.length === 0 || !assignedTo}
            >
              {isSubmitting ? (
                <>
                  <span className="spinner-small"></span>
                  Dispatching Staff...
                </>
              ) : (
                'Confirm & Dispatch'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
