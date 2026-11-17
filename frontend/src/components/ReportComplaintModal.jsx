import React, { useState } from 'react';
import { createComplaint } from '../services/api';

const CATEGORIES = [
  'Roads & Footpaths',
  'Garbage & Solid Waste',
  'Street Lighting',
  'Drainage & Water Supply',
  'Traffic & Signage',
  'Parks & Public Spaces',
  'Other',
];

const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

export default function ReportComplaintModal({ isOpen, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    description: '',
    category: 'Roads & Footpaths',
    severity: 'Medium',
    latitude: '',
    longitude: '',
    imageUrl: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [geoLocating, setGeoLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState(null);
  const [error, setError] = useState(null);
  const [duplicateWarning, setDuplicateWarning] = useState(null);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
    if (duplicateWarning) setDuplicateWarning(null);
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      setGeoMessage({ type: 'error', text: 'Geolocation is not supported by your browser.' });
      return;
    }

    setGeoLocating(true);
    setGeoMessage(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setFormData((prev) => ({
          ...prev,
          latitude: lat.toString(),
          longitude: lng.toString(),
        }));
        setGeoLocating(false);
        setGeoMessage({
          type: 'success',
          text: `📍 GPS detected: ${lat}, ${lng} (±${Math.round(pos.coords.accuracy)}m)`,
        });
      },
      (err) => {
        setGeoLocating(false);
        setGeoMessage({
          type: 'error',
          text: `Unable to retrieve location: ${err.message}. Please enter coordinates manually.`,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setDuplicateWarning(null);

    // Validation
    const desc = formData.description.trim();
    if (!desc) {
      setError('Please provide a description of the civic problem.');
      return;
    }

    const latNum = parseFloat(formData.latitude);
    const lngNum = parseFloat(formData.longitude);

    if (isNaN(latNum) || isNaN(lngNum)) {
      setError('Please provide valid numeric coordinates for latitude and longitude.');
      return;
    }

    if (latNum < -90 || latNum > 90) {
      setError('Latitude must be between -90 and 90 degrees.');
      return;
    }

    if (lngNum < -180 || lngNum > 180) {
      setError('Longitude must be between -180 and 180 degrees.');
      return;
    }

    setIsLoading(true);

    try {
      // Backend expects GeoJSON Point coordinates: [longitude, latitude]
      const payload = {
        description: desc,
        category: formData.category,
        severity: formData.severity,
        location: {
          type: 'Point',
          coordinates: [lngNum, latNum],
        },
      };

      if (formData.imageUrl.trim()) {
        payload.imageUrl = formData.imageUrl.trim();
      }

      const res = await createComplaint(payload);

      // Check if backend flagged duplicate
      if (res?.isDuplicate) {
        setDuplicateWarning({
          message: res.message || 'Potential duplicate complaint found within 100 meters.',
          matches: res.matches || [],
        });
        setIsLoading(false);
        return;
      }

      // Success
      onSuccess(res.complaint);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to submit complaint. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-container report-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <span className="modal-icon">📢</span>
            <h2>Report a Civic Issue</h2>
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

        <p className="modal-subtitle">
          Submit a localized civic grievance to the municipal authority. All reports are geo-referenced
          and audited through the municipal resolution lifecycle.
        </p>

        {/* Error Alert */}
        {error && (
          <div className="auth-alert error">
            <span className="alert-icon">⚠️</span>
            <span>{error}</span>
          </div>
        )}

        {/* Duplicate Warning Alert */}
        {duplicateWarning && (
          <div className="duplicate-alert-banner">
            <div className="dup-header">
              <span className="dup-icon">⚠️</span>
              <div>
                <strong>Duplicate Complaint Detected Nearby</strong>
                <p>{duplicateWarning.message}</p>
              </div>
            </div>
            {duplicateWarning.matches?.length > 0 && (
              <div className="dup-matches-list">
                <span className="dup-list-title">Existing Active Report(s) within 100m:</span>
                {duplicateWarning.matches.map((match) => (
                  <div key={match._id} className="dup-match-item">
                    <div className="dup-match-top">
                      <span className="dup-match-cat">{match.category || 'General'}</span>
                      <span className={`status-pill status-${match.status?.toLowerCase().replace(/\s+/g, '-')}`}>
                        {match.status}
                      </span>
                    </div>
                    <p className="dup-match-desc">{match.description}</p>
                    <span className="dup-match-date">
                      Reported: {new Date(match.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <p className="dup-footer-hint">
              A report for this issue is already in the municipal pipeline. Duplicate submission has been prevented to avoid redundant staff dispatch.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="report-form">
          <div className="form-row">
            <div className="form-group flex-1">
              <label htmlFor="comp-category">Issue Category *</label>
              <select
                id="comp-category"
                name="category"
                value={formData.category}
                onChange={handleChange}
                disabled={isLoading}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group flex-1">
              <label htmlFor="comp-severity">Severity Level *</label>
              <select
                id="comp-severity"
                name="severity"
                value={formData.severity}
                onChange={handleChange}
                disabled={isLoading}
              >
                {SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>
                    {sev} Priority
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="comp-description">Issue Description *</label>
            <textarea
              id="comp-description"
              name="description"
              rows="3"
              placeholder="Describe the problem, nearby landmark, or road name (e.g., Deep pothole near Metro Pillar 42 causing traffic congestion)..."
              value={formData.description}
              onChange={handleChange}
              disabled={isLoading}
              required
            ></textarea>
          </div>

          {/* Coordinates Section */}
          <div className="coordinates-card">
            <div className="coords-header">
              <label>Geographic Coordinates *</label>
              <button
                type="button"
                className="btn-location"
                onClick={handleGetLocation}
                disabled={isLoading || geoLocating}
              >
                {geoLocating ? 'Detecting GPS...' : '📍 Use Current Location'}
              </button>
            </div>

            {geoMessage && (
              <div className={`geo-feedback ${geoMessage.type}`}>
                {geoMessage.text}
              </div>
            )}

            <div className="form-row coords-row">
              <div className="form-group flex-1">
                <label htmlFor="comp-lat">Latitude (-90 to 90) *</label>
                <input
                  id="comp-lat"
                  type="number"
                  step="any"
                  name="latitude"
                  placeholder="e.g. 12.971598"
                  value={formData.latitude}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                />
              </div>

              <div className="form-group flex-1">
                <label htmlFor="comp-lng">Longitude (-180 to 180) *</label>
                <input
                  id="comp-lng"
                  type="number"
                  step="any"
                  name="longitude"
                  placeholder="e.g. 77.594566"
                  value={formData.longitude}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                />
              </div>
            </div>
            <span className="form-hint">
              Coordinates are mapped to MongoDB 2dsphere GeoJSON format <code>[longitude, latitude]</code> for radius &amp; duplicate verification.
            </span>
          </div>

          <div className="form-group">
            <label htmlFor="comp-image">Image URL (Optional)</label>
            <input
              id="comp-image"
              type="url"
              name="imageUrl"
              placeholder="https://example.com/photos/pothole.jpg"
              value={formData.imageUrl}
              onChange={handleChange}
              disabled={isLoading}
            />
            <span className="form-hint">
              Provide a direct image URL if hosted online. (For real-time object detection preview, use the AI Detection tab).
            </span>
          </div>

          <div className="report-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={isLoading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <span className="spinner-small"></span>
                  Submitting Issue...
                </>
              ) : (
                'Submit Civic Complaint'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
