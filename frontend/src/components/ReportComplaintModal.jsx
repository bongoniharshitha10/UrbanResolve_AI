import React, { useState, useRef, useEffect } from 'react';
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
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export default function ReportComplaintModal({ isOpen, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    description: '',
    category: 'Roads & Footpaths',
    severity: 'Medium',
    latitude: '',
    longitude: '',
  });

  const [selectedImage, setSelectedImage] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [geoLocating, setGeoLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState(null);
  const [error, setError] = useState(null);
  const [duplicateWarning, setDuplicateWarning] = useState(null);
  const fileInputRef = useRef(null);

  // Revoke object URL on replacement or unmount
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  if (!isOpen) return null;

  const resetModalState = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setFormData({
      description: '',
      category: 'Roads & Footpaths',
      severity: 'Medium',
      latitude: '',
      longitude: '',
    });
    setSelectedImage(null);
    setPreviewUrl(null);
    setGeoMessage(null);
    setError(null);
    setDuplicateWarning(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (isLoading) return;
    resetModalState();
    onClose();
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (error) setError(null);
    if (duplicateWarning) setDuplicateWarning(null);
  };

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError('Invalid image format. Please select a JPEG, PNG, or WebP photograph.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setError('Selected image exceeds the 5 MB file size limit.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setError(null);
    if (duplicateWarning) setDuplicateWarning(null);
    setSelectedImage(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleRemoveImage = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedImage(null);
    setPreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (error) setError(null);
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

    if (!selectedImage) {
      setError('Please attach a photograph of the civic issue (JPEG, PNG, or WebP, max 5 MB).');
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
      const payload = new FormData();
      payload.append('image', selectedImage);
      payload.append('description', desc);
      payload.append('category', formData.category);
      payload.append('severity', formData.severity);
      payload.append('latitude', String(latNum));
      payload.append('longitude', String(lngNum));

      const res = await createComplaint(payload);

      // Notify parent that complaint was saved (preserving citizen category and image)
      onSuccess(res.complaint);

      // If flagged as a possible duplicate, show notice before closing without discarding report
      if (res?.isDuplicateFlagged) {
        setDuplicateWarning({
          message:
            res.message ||
            'Your complaint was submitted and flagged for officer duplicate review.',
          matches: res.potentialDuplicates || [],
        });
        setIsLoading(false);
        return;
      }

      resetModalState();
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to submit complaint. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={handleClose}>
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
            onClick={handleClose}
            aria-label="Close dialog"
            disabled={isLoading}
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
                <strong>Complaint Submitted &amp; Flagged as Possible Duplicate</strong>
                <p>{duplicateWarning.message}</p>
              </div>
            </div>
            {duplicateWarning.matches?.length > 0 && (
              <div className="dup-matches-list">
                <span className="dup-list-title">Nearby Active Report(s) within 100m:</span>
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
              Your complaint and photograph were saved and routed normally. A Municipal Officer will review the possible overlap.
            </p>
            <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-primary" onClick={handleClose}>
                Done
              </button>
            </div>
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

          {/* Required Photograph Upload Section */}
          <div className="form-group">
            <label htmlFor="comp-image-file">Complaint Photograph *</label>
            <input
              ref={fileInputRef}
              id="comp-image-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="file-input-hidden"
              onChange={handleImageChange}
              disabled={isLoading}
            />

            {!previewUrl ? (
              <div
                className="report-upload-box"
                onClick={() => !isLoading && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isLoading) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                <span className="upload-icon">📷</span>
                <strong>Click to select a complaint photograph</strong>
                <span className="upload-hint">JPEG, PNG, or WebP (Max 5 MB)</span>
              </div>
            ) : (
              <div className="report-preview-card">
                <img
                  src={previewUrl}
                  alt="Selected civic issue preview"
                  className="report-preview-img"
                />
                <div className="report-preview-footer">
                  <div className="report-file-info">
                    <span className="meta-name">{selectedImage?.name}</span>
                    <span className="upload-hint">
                      {selectedImage ? `${(selectedImage.size / (1024 * 1024)).toFixed(2)} MB` : ''}
                    </span>
                  </div>
                  <div className="report-preview-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '6px 12px', fontSize: '12px' }}
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isLoading}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={handleRemoveImage}
                      disabled={isLoading}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            )}
            <span className="form-hint">
              Photos are validated and securely stored in Cloudinary.
            </span>
          </div>

          <div className="report-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleClose}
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
                  Uploading &amp; Submitting...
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
