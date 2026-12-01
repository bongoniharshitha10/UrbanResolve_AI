import React, { useState } from 'react';
import { assignComplaint } from '../services/api';

const SUGGESTED_TEAMS = [
  { name: 'Road Maintenance Crew Alpha', id: 'TEAM-ROAD-01' },
  { name: 'Sanitation & Waste Squad B', id: 'TEAM-SAN-02' },
  { name: 'Water & Drainage Unit C', id: 'TEAM-WAT-03' },
  { name: 'Electrical & Streetlight Team D', id: 'TEAM-ELC-04' },
];

export default function AssignStaffModal({ isOpen, onClose, complaint, onAssignSuccess }) {
  const [assignedTeamName, setAssignedTeamName] = useState('');
  const [assignedTeamId, setAssignedTeamId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen || !complaint) return null;

  const handleQuickSelect = (team) => {
    setAssignedTeamName(team.name);
    setAssignedTeamId(team.id);
    if (error) setError(null);
  };

  const handleClose = () => {
    setAssignedTeamName('');
    setAssignedTeamId('');
    setError(null);
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const trimmedTeamName = assignedTeamName.trim();
    const trimmedTeamId = assignedTeamId.trim();

    if (!trimmedTeamName) {
      setError('Please enter or select a municipal field team name.');
      return;
    }

    setIsSubmitting(true);

    try {
      const payload = {
        assignedTeamName: trimmedTeamName,
      };
      if (trimmedTeamId) {
        payload.assignedTeamId = trimmedTeamId;
      }

      const updatedComplaint = await assignComplaint(complaint._id, payload);
      onAssignSuccess(updatedComplaint);
      handleClose();
    } catch (err) {
      setError(err.message || 'Failed to assign complaint to municipal field team.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={handleClose}>
      <div
        className="modal-container assign-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <span className="modal-icon">👷</span>
            <h2>Assign Municipal Field Team</h2>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={handleClose}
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
        <div className="field-team-notice">
          <span className="notice-icon">🛡️</span>
          <div className="notice-text">
            <strong>Municipal Field Team Dispatch:</strong>
            <p>
              Assign this verified complaint to a municipal field crew. The officer retains full
              operational tracking to start work and confirm resolution.
            </p>
          </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="auth-alert error">
            <span className="alert-icon">⚠️</span>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="assign-form">
          <div className="form-group">
            <label>Quick-Fill Municipal Crew (Optional)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
              {SUGGESTED_TEAMS.map((team) => (
                <button
                  key={team.id}
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '6px 10px', fontSize: '12px' }}
                  onClick={() => handleQuickSelect(team)}
                  disabled={isSubmitting}
                >
                  {team.name}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="assign-team-name">Municipal Field Team Name *</label>
            <input
              id="assign-team-name"
              type="text"
              placeholder="e.g. Ward 12 Road Repair Crew"
              value={assignedTeamName}
              onChange={(e) => {
                setAssignedTeamName(e.target.value);
                if (error) setError(null);
              }}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="assign-team-id">Team Identifier (Optional)</label>
            <input
              id="assign-team-id"
              type="text"
              placeholder="e.g. TEAM-ROAD-12"
              value={assignedTeamId}
              onChange={(e) => {
                setAssignedTeamId(e.target.value);
                if (error) setError(null);
              }}
              disabled={isSubmitting}
            />
            <span className="form-hint">
              Transitions complaint status from <strong>Verified</strong> to <strong>Assigned</strong>.
            </span>
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting || !assignedTeamName.trim()}
            >
              {isSubmitting ? (
                <>
                  <span className="spinner-small"></span>
                  Assigning Team...
                </>
              ) : (
                'Confirm & Dispatch Team'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
