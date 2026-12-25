import React, { useState, useEffect, useRef } from 'react';
import { assignComplaint } from '../services/api';

const SUGGESTED_TEAMS = [
  { name: 'Road Maintenance Crew', id: 'TEAM-ROAD-01' },
  { name: 'Sanitation & Waste Team', id: 'TEAM-SAN-02' },
  { name: 'Water Supply Team', id: 'TEAM-WAT-03' },
  { name: 'Drainage Maintenance Team', id: 'TEAM-DRN-04' },
  { name: 'Electrical & Streetlight Team', id: 'TEAM-ELC-05' },
  { name: 'General Municipal Team', id: 'TEAM-GEN-06' },
];

export const getRecommendedTeamForCategory = (complaint = {}) => {
  const categoryText = `${complaint?.category || ''} ${complaint?.aiDetection?.primaryIssue || ''}`
    .toLowerCase()
    .trim();

  if (categoryText.includes('pothole') || categoryText.includes('road')) {
    return SUGGESTED_TEAMS[0];
  }
  if (categoryText.includes('garbage') || categoryText.includes('waste')) {
    return SUGGESTED_TEAMS[1];
  }
  if (categoryText.includes('water_leakage') || categoryText.includes('water leakage') || categoryText.includes('water supply')) {
    return SUGGESTED_TEAMS[2];
  }
  if (categoryText.includes('drainage')) {
    return SUGGESTED_TEAMS[3];
  }
  if (categoryText.includes('streetlight') || categoryText.includes('electrical') || categoryText.includes('light')) {
    return SUGGESTED_TEAMS[4];
  }
  return SUGGESTED_TEAMS[5];
};

export default function AssignStaffModal({
  isOpen,
  onClose,
  complaint,
  onSuccess,
  onAssignSuccess,
}) {
  const [assignedTeamName, setAssignedTeamName] = useState('');
  const [assignedTeamId, setAssignedTeamId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const lastComplaintIdRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !complaint?._id) {
      lastComplaintIdRef.current = null;
      return;
    }
    if (lastComplaintIdRef.current !== complaint._id) {
      const recommended = getRecommendedTeamForCategory(complaint);
      setAssignedTeamName(recommended.name);
      setAssignedTeamId(recommended.id);
      setError(null);
      lastComplaintIdRef.current = complaint._id;
    }
  }, [isOpen, complaint]);

  if (!isOpen || !complaint) return null;

  const recommendedTeam = getRecommendedTeamForCategory(complaint);

  const handleQuickSelect = (team) => {
    setAssignedTeamName(team.name);
    setAssignedTeamId(team.id);
    if (error) setError(null);
  };

  const handleClose = () => {
    setAssignedTeamName('');
    setAssignedTeamId('');
    setError(null);
    lastComplaintIdRef.current = null;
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
      const notifyParent =
        typeof onAssignSuccess === 'function'
          ? onAssignSuccess
          : typeof onSuccess === 'function'
            ? onSuccess
            : null;
      if (notifyParent) {
        notifyParent(updatedComplaint);
      }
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
            <label>
              Quick-Fill Municipal Crew (Recommended: <strong>{recommendedTeam.name}</strong>)
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
              {SUGGESTED_TEAMS.map((team) => {
                const isRecommended = team.id === recommendedTeam.id;
                return (
                  <button
                    key={team.id}
                    type="button"
                    className={isRecommended ? 'btn-teal' : 'btn-secondary'}
                    style={{ padding: '6px 10px', fontSize: '12px' }}
                    onClick={() => handleQuickSelect(team)}
                    disabled={isSubmitting}
                  >
                    {team.name}
                  </button>
                );
              })}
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
