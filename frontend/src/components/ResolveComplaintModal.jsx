import React, { useState } from 'react';
import { resolveComplaint } from '../services/api';

export default function ResolveComplaintModal({
  isOpen,
  onClose,
  complaint,
  onSuccess,
  onResolveSuccess,
}) {
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolvedImageUrl, setResolvedImageUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen || !complaint) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    setIsSubmitting(true);

    try {
      const payload = {};
      if (resolutionNote.trim()) {
        payload.resolutionNote = resolutionNote.trim();
      }
      if (resolvedImageUrl.trim()) {
        const trimmedUrl = resolvedImageUrl.trim();
        if (!/^https?:\/\//i.test(trimmedUrl)) {
          setError('Resolution proof image URL must start with http:// or https://.');
          setIsSubmitting(false);
          return;
        }
        payload.resolvedImageUrl = trimmedUrl;
      }

      const updatedComplaint = await resolveComplaint(complaint._id, payload);
      setResolutionNote('');
      setResolvedImageUrl('');
      const notifySuccess =
        typeof onSuccess === 'function'
          ? onSuccess
          : typeof onResolveSuccess === 'function'
            ? onResolveSuccess
            : null;
      if (notifySuccess) {
        notifySuccess(updatedComplaint);
      }
      if (typeof onClose === 'function') {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Failed to submit resolution.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-container resolve-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <span className="modal-icon">🏁</span>
            <h2>Resolve &amp; Close Incident</h2>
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
            <span className="summary-label">Incident ID:</span>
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

        {/* Error Alert */}
        {error && (
          <div className="auth-alert error">
            <span className="alert-icon">⚠️</span>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="resolve-form">
          <div className="form-group">
            <label htmlFor="resolve-note">Officer Resolution Confirmation Note</label>
            <textarea
              id="resolve-note"
              rows="3"
              placeholder="Detail the verified remediation carried out by the field team (e.g. Cleared debris, patched pothole, restored drainage flow)..."
              value={resolutionNote}
              onChange={(e) => {
                setResolutionNote(e.target.value);
                if (error) setError(null);
              }}
              disabled={isSubmitting}
            ></textarea>
            <span className="form-hint">
              This note will be recorded in the permanent audit trail and made visible to the citizen.
            </span>
          </div>

          <div className="form-group">
            <label htmlFor="resolve-img-url">Resolution Proof Image URL (Optional)</label>
            <input
              id="resolve-img-url"
              type="url"
              placeholder="https://example.com/photos/repaired-street.jpg"
              value={resolvedImageUrl}
              onChange={(e) => {
                setResolvedImageUrl(e.target.value);
                if (error) setError(null);
              }}
              disabled={isSubmitting}
            />
            <span className="form-hint">
              Direct web URL to post-remediation photographic evidence.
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
              className="btn-primary btn-resolve-confirm"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <span className="spinner-small"></span>
                  Recording Resolution...
                </>
              ) : (
                'Confirm Incident Resolved'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
