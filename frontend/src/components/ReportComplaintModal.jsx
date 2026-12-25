import React, { useState, useRef, useEffect } from 'react';
import {
  createComplaint,
  precheckStreetView,
  fetchCitizenStreetViewImageUrl,
  precheckDuplicates,
} from '../services/api';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const WIZARD_STEPS = [
  { num: 1, label: 'Details & Photo' },
  { num: 2, label: 'Location Check' },
  { num: 3, label: 'Duplicate Check' },
  { num: 4, label: 'Review & Submit' },
];

export default function ReportComplaintModal({ isOpen, onClose, onSuccess }) {
  const [step, setStep] = useState(1);
  const [description, setDescription] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [locationConfirmed, setLocationConfirmed] = useState(false);

  const [selectedImage, setSelectedImage] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [geoLocating, setGeoLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState(null);
  const [error, setError] = useState(null);

  // Step 2: Pre-submission Street View state
  const [svLoading, setSvLoading] = useState(false);
  const [svData, setSvData] = useState(null);
  const [svImageUrl, setSvImageUrl] = useState(null);

  // Step 3: Pre-submission Duplicate Check state
  const [dupLoading, setDupLoading] = useState(false);
  const [dupData, setDupData] = useState(null);
  const [confirmSeparateIssue, setConfirmSeparateIssue] = useState(false);
  const [expandedMatchId, setExpandedMatchId] = useState(null);

  // Step 4: Final submission race-condition duplicate prompt
  const [finalDupPrompt, setFinalDupPrompt] = useState(null);
  const [duplicateWarning, setDuplicateWarning] = useState(null);

  const fileInputRef = useRef(null);
  const submitLockRef = useRef(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (svImageUrl) URL.revokeObjectURL(svImageUrl);
    };
  }, [svImageUrl]);

  if (!isOpen) return null;

  const resetModalState = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (svImageUrl) URL.revokeObjectURL(svImageUrl);
    setStep(1);
    setDescription('');
    setLatitude('');
    setLongitude('');
    setLocationConfirmed(false);
    setSelectedImage(null);
    setPreviewUrl(null);
    setGeoMessage(null);
    setError(null);
    setSvLoading(false);
    setSvData(null);
    setSvImageUrl(null);
    setDupLoading(false);
    setDupData(null);
    setConfirmSeparateIssue(false);
    setExpandedMatchId(null);
    setFinalDupPrompt(null);
    setDuplicateWarning(null);
    submitLockRef.current = false;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (isLoading) return;
    resetModalState();
    onClose();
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

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setError(null);
    setSelectedImage(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleRemoveImage = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedImage(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (error) setError(null);
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      setGeoMessage({ type: 'error', text: 'Geolocation is not supported by your browser.' });
      return;
    }

    setGeoLocating(true);
    setGeoMessage(null);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const accuracyMeters = Math.round(pos.coords.accuracy || 0);
        setLatitude(lat.toString());
        setLongitude(lng.toString());
        setLocationConfirmed(false);
        setGeoLocating(false);
        if (accuracyMeters > 1000) {
          setGeoMessage({
            type: 'error',
            text: `Approximate browser/IP location detected: ${lat}, ${lng} (±${accuracyMeters}m). Desktop browsers without GPS may point to another city or state — please verify or enter your exact coordinates below.`,
          });
        } else {
          setGeoMessage({
            type: 'success',
            text: `Location captured: ${lat}, ${lng} (±${accuracyMeters}m)`,
          });
        }
      },
      (err) => {
        setGeoLocating(false);
        setLocationConfirmed(false);
        setGeoMessage({
          type: 'error',
          text: `Location permission error: ${err.message}. You may enter coordinates manually below.`,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const validateStep1 = () => {
    const desc = description.trim();
    if (!desc) {
      setError('Please describe the civic problem you observed.');
      return false;
    }
    if (!selectedImage) {
      setError('Please upload a complaint photograph (JPEG, PNG, or WebP, max 5 MB).');
      return false;
    }
    const latNum = parseFloat(latitude);
    const lngNum = parseFloat(longitude);
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) {
      setError('Please capture your current location or enter valid numeric latitude and longitude.');
      return false;
    }
    if (latNum < -90 || latNum > 90) {
      setError('Latitude must be between -90 and 90 degrees.');
      return false;
    }
    if (lngNum < -180 || lngNum > 180) {
      setError('Longitude must be between -180 and 180 degrees.');
      return false;
    }
    return true;
  };

  const runStreetViewCheck = async () => {
    const latNum = parseFloat(latitude);
    const lngNum = parseFloat(longitude);
    setSvLoading(true);
    setSvData(null);
    if (svImageUrl) {
      URL.revokeObjectURL(svImageUrl);
      setSvImageUrl(null);
    }
    try {
      const res = await precheckStreetView(latNum, lngNum);
      setSvData(res);
      if (res?.available) {
        try {
          const objUrl = await fetchCitizenStreetViewImageUrl(
            latNum,
            lngNum,
            res.previewImageProxyUrl
          );
          setSvImageUrl(objUrl);
        } catch {
          // Reference image preview failed; metadata & panorama link remain usable
        }
      }
    } catch (err) {
      setSvData({
        status: 'error',
        available: false,
        error: err.message || 'Unable to reach Street View verification service.',
        note: 'You can still confirm your location manually and continue.',
      });
    } finally {
      setSvLoading(false);
    }
  };

  const runDuplicateCheck = async () => {
    const latNum = parseFloat(latitude);
    const lngNum = parseFloat(longitude);
    setDupLoading(true);
    setDupData(null);
    setExpandedMatchId(null);
    try {
      const res = await precheckDuplicates({
        latitude: latNum,
        longitude: lngNum,
        description: description.trim(),
      });
      setDupData(res);
    } catch (err) {
      setDupData({
        hasDuplicates: false,
        matches: [],
        error: err.message || 'Duplicate check unavailable right now. Backend will recheck on submit.',
      });
    } finally {
      setDupLoading(false);
    }
  };

  const handleGoToStep2 = async () => {
    setError(null);
    if (!validateStep1()) return;
    setLocationConfirmed(false);
    setStep(2);
    await runStreetViewCheck();
  };

  const handleConfirmLocationAndGoStep3 = async () => {
    setError(null);
    setLocationConfirmed(true);
    setConfirmSeparateIssue(false);
    setStep(3);
    await runDuplicateCheck();
  };

  const handleRejectLocation = () => {
    setLocationConfirmed(false);
    setError('Please adjust or re-capture the GPS coordinates for your issue.');
    setStep(1);
  };

  const handleGoToStep4 = (separateConfirmed = false) => {
    setError(null);
    setConfirmSeparateIssue(Boolean(separateConfirmed));
    setFinalDupPrompt(null);
    setStep(4);
  };

  const submitFinalComplaint = async (forceSeparateConfirm = false) => {
    if (submitLockRef.current || isLoading) return;
    setError(null);

    if (!validateStep1() || !locationConfirmed) {
      setError('Please complete and confirm all required steps before submitting.');
      return;
    }

    submitLockRef.current = true;
    setIsLoading(true);

    try {
      const latNum = parseFloat(latitude);
      const lngNum = parseFloat(longitude);
      const payload = new FormData();
      payload.append('image', selectedImage);
      payload.append('description', description.trim());
      payload.append('latitude', String(latNum));
      payload.append('longitude', String(lngNum));
      payload.append(
        'confirmSeparateIssue',
        forceSeparateConfirm || confirmSeparateIssue ? 'true' : 'require_confirmation'
      );

      const res = await createComplaint(payload);
      onSuccess(res.complaint);

      if (res?.isDuplicateFlagged) {
        setDuplicateWarning({
          message:
            res.message ||
            'Your complaint was submitted and flagged for officer duplicate review.',
          matches: res.potentialDuplicates || [],
        });
        return;
      }

      resetModalState();
      onClose();
    } catch (err) {
      if (err?.data?.code === 'DUPLICATE_CONFIRMATION_REQUIRED') {
        setFinalDupPrompt({
          message: err.message || 'A similar complaint may already have been reported nearby.',
          matches: err.data.potentialDuplicates || [],
        });
        return;
      }
      setError(err.message || 'Failed to submit complaint. Please try again.');
    } finally {
      submitLockRef.current = false;
      setIsLoading(false);
    }
  };

  const renderDuplicateMatchesList = (matches = []) => (
    <div className="dup-matches-list">
      {matches.map((match) => {
        const isMatchOpen = expandedMatchId === match._id;
        return (
          <div key={match._id} className="dup-match-item">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <strong>
                {match.ticketCode || `#${String(match._id).slice(-6)}`} • {match.category || 'Civic Report'}
              </strong>
              <span className={`status-pill status-${match.status?.toLowerCase().replace(/\s+/g, '-')}`}>
                {match.status}
              </span>
            </div>
            <p style={{ margin: '0 0 6px' }}>{match.description}</p>
            <div className="admin-muted" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '12px' }}>
              <span>📍 {match.areaLabel || 'Location unavailable'}</span>
              {typeof match.distanceMeters === 'number' && (
                <span>~{match.distanceMeters}m away</span>
              )}
              <span>Reported: {new Date(match.createdAt).toLocaleDateString()}</span>
            </div>
            <div style={{ marginTop: '6px' }}>
              <button
                type="button"
                className="read-more-btn"
                onClick={() => setExpandedMatchId(isMatchOpen ? null : match._id)}
              >
                {isMatchOpen ? 'Hide Existing Complaint' : 'View Existing Complaint'}
              </button>
            </div>
            {isMatchOpen && (
              <div className="dup-match-detail-box">
                <div><strong>Reference ID:</strong> <code>{match._id}</code></div>
                <div><strong>Area:</strong> {match.areaLabel || 'Location unavailable'}</div>
                <div><strong>Status:</strong> {match.status}</div>
                <div><strong>Description:</strong> {match.description}</div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="modal-backdrop" onClick={handleClose}>
      <div
        className="modal-container report-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-modal-title"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <h2 id="report-modal-title">Report a Civic Issue</h2>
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

        <div className="wizard-steps-bar" aria-label="Submission steps">
          {WIZARD_STEPS.map((item) => (
            <div
              key={item.num}
              className={`wizard-step-pill ${step === item.num ? 'active' : step > item.num ? 'completed' : ''
                }`}
            >
              <span className="wizard-step-num">{step > item.num ? '✓' : item.num}</span>
              <span className="wizard-step-label">{item.label}</span>
            </div>
          ))}
        </div>

        {error && (
          <div className="auth-alert error" style={{ marginBottom: '12px' }}>
            <span>{error}</span>
          </div>
        )}

        {duplicateWarning ? (
          <div className="duplicate-alert-banner">
            <strong>Complaint Submitted &amp; Flagged as Possible Duplicate</strong>
            <p style={{ margin: '4px 0 8px' }}>{duplicateWarning.message}</p>
            {duplicateWarning.matches?.length > 0 && renderDuplicateMatchesList(duplicateWarning.matches)}
            <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-teal" onClick={handleClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* STEP 1: Complaint Details & Image */}
            {step === 1 && (
              <div className="report-form">
                <div className="form-group">
                  <label htmlFor="comp-description">Issue Description *</label>
                  <textarea
                    id="comp-description"
                    name="description"
                    rows="3"
                    placeholder="Describe the civic problem you noticed..."
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      if (error) setError(null);
                    }}
                    disabled={isLoading}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="comp-image">
                    Complaint Photograph * (Primary Evidence • JPEG, PNG, WebP • Max 5 MB)
                  </label>
                  <div className="image-upload-preview-box">
                    <input
                      ref={fileInputRef}
                      id="comp-image"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageChange}
                      disabled={isLoading}
                    />

                    {previewUrl && (
                      <div style={{ marginTop: '10px' }}>
                        <img
                          src={previewUrl}
                          alt="Complaint upload preview"
                          className="image-upload-preview-img"
                        />
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginTop: '8px',
                          }}
                        >
                          <span className="admin-muted">
                            {selectedImage?.name} ({(selectedImage.size / (1024 * 1024)).toFixed(2)} MB)
                          </span>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={handleRemoveImage}
                            disabled={isLoading}
                          >
                            Remove Photo
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={{ margin: 0 }}>GPS Location *</label>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleGetLocation}
                      disabled={geoLocating}
                    >
                      {geoLocating ? 'Capturing GPS...' : '📍 Capture Current GPS'}
                    </button>
                  </div>

                  {geoMessage && (
                    <p
                      className={geoMessage.type === 'error' ? 'street-view-error' : 'admin-muted'}
                      style={{ margin: '6px 0 0', fontSize: '12.5px' }}
                    >
                      {geoMessage.text}
                    </p>
                  )}

                  <div className="coords-grid" style={{ marginTop: '8px' }}>
                    <div>
                      <label htmlFor="comp-lat" className="admin-muted" style={{ fontSize: '12px' }}>
                        Latitude
                      </label>
                      <input
                        id="comp-lat"
                        type="number"
                        step="any"
                        placeholder="e.g., 17.1964"
                        value={latitude}
                        onChange={(e) => {
                          setLatitude(e.target.value);
                          setLocationConfirmed(false);
                        }}
                      />
                    </div>
                    <div>
                      <label htmlFor="comp-lng" className="admin-muted" style={{ fontSize: '12px' }}>
                        Longitude
                      </label>
                      <input
                        id="comp-lng"
                        type="number"
                        step="any"
                        placeholder="e.g., 78.5972"
                        value={longitude}
                        onChange={(e) => {
                          setLongitude(e.target.value);
                          setLocationConfirmed(false);
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="wizard-actions-bar">
                  <button type="button" className="btn-secondary" onClick={handleClose}>
                    Cancel
                  </button>
                  <button type="button" className="btn-teal" onClick={handleGoToStep2}>
                    Next: Verify Location →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Location Confirmation & Street View */}
            {step === 2 && (
              <div className="wizard-step-panel">
                <h3 style={{ margin: '0 0 6px', fontSize: '16px' }}>
                  Confirm Reported Location
                </h3>
                <p className="admin-muted" style={{ margin: '0 0 12px', fontSize: '13px' }}>
                  Coordinates: <strong>{latitude}, {longitude}</strong>
                  {svData?.areaName ? ` • Area: ${svData.areaName}` : ''}
                </p>

                {svLoading ? (
                  <div className="loading-state" style={{ padding: '24px' }}>
                    <div className="loading-spinner-large"></div>
                    <p>Checking Google Street View availability...</p>
                  </div>
                ) : svData?.available ? (
                  <div className="wizard-sv-box">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      <span className="sv-status-badge sv-status-available">
                        Street View Available
                      </span>
                      {svData.imageryDate && (
                        <span className="admin-muted" style={{ fontSize: '12px' }}>
                          Latest Capture Date: <strong>{svData.imageryDate}</strong>
                          {typeof svData.distanceMeters === 'number'
                            ? ` • ~${svData.distanceMeters}m from reported coordinates`
                            : ''}
                        </span>
                      )}
                    </div>

                    {svImageUrl && (
                      <div style={{ marginBottom: '8px' }}>
                        <img
                          src={svImageUrl}
                          alt="Static Street View reference preview"
                          className="street-view-preview-img"
                        />
                        <span className="admin-muted" style={{ fontSize: '11.5px', display: 'block', marginTop: '4px' }}>
                          Static Street View reference preview (historical imagery).
                        </span>
                      </div>
                    )}

                    {svData.referenceUrl && (
                      <a
                        href={svData.referenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary"
                        style={{ display: 'inline-block', textDecoration: 'none', marginBottom: '8px' }}
                      >
                        Open Interactive 360° Panorama ↗
                      </a>
                    )}

                    <p className="street-view-disclaimer">
                      Historical Street View imagery only verifies the street location — your
                      uploaded photograph remains the primary evidence of the current civic issue.
                    </p>
                  </div>
                ) : (
                  <div className="wizard-sv-box">
                    <span className="sv-status-badge sv-status-unavailable" style={{ marginBottom: '8px' }}>
                      Street View Unavailable
                    </span>
                    <p className="admin-muted" style={{ margin: '4px 0 0', fontSize: '13px' }}>
                      {svData?.error ||
                        svData?.note ||
                        'Google Street View imagery is unavailable for these coordinates.'}
                    </p>
                    <p className="admin-muted" style={{ margin: '6px 0 0', fontSize: '12.5px' }}>
                      You can confirm this location manually if the GPS coordinates match your
                      uploaded photograph.
                    </p>
                  </div>
                )}

                {!svLoading && (
                  <div className="wizard-confirm-prompt">
                    <p style={{ margin: '0 0 10px', fontWeight: 600, fontSize: '13.5px' }}>
                      {svData?.available
                        ? 'Does this Street View location match the location of your reported issue?'
                        : 'Confirm that these coordinates match the location of your reported issue:'}
                    </p>
                    <div className="wizard-actions-bar">
                      <button type="button" className="btn-secondary" onClick={handleRejectLocation}>
                        No, Adjust Location
                      </button>
                      <button
                        type="button"
                        className="btn-teal"
                        onClick={handleConfirmLocationAndGoStep3}
                      >
                        {svData?.available ? 'Yes, Location Matches →' : 'Confirm Location Manually →'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* STEP 3: Duplicate Complaint Check */}
            {step === 3 && (
              <div className="wizard-step-panel">
                <h3 style={{ margin: '0 0 8px', fontSize: '16px' }}>
                  Nearby Duplicate Check (100m Radius)
                </h3>

                {dupLoading ? (
                  <div className="loading-state" style={{ padding: '24px' }}>
                    <div className="loading-spinner-large"></div>
                    <p>Checking for nearby active complaints...</p>
                  </div>
                ) : dupData?.hasDuplicates ? (
                  <div className="duplicate-alert-banner">
                    <strong>A similar complaint may already have been reported nearby.</strong>
                    <p style={{ margin: '4px 0 10px', fontSize: '13px' }}>
                      Review the active report(s) below. If your issue is genuinely separate, you
                      can continue with a separate complaint.
                    </p>
                    {renderDuplicateMatchesList(dupData.matches)}

                    <div className="wizard-actions-bar" style={{ marginTop: '14px' }}>
                      <button type="button" className="btn-secondary" onClick={() => setStep(1)}>
                        Return and Review
                      </button>
                      <button
                        type="button"
                        className="btn-teal"
                        onClick={() => handleGoToStep4(true)}
                      >
                        Continue with Separate Complaint →
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="auth-alert success" style={{ marginBottom: '14px' }}>
                      <span>
                        {dupData?.error ||
                          'No similar active complaint was found nearby. You can continue.'}
                      </span>
                    </div>
                    <div className="wizard-actions-bar">
                      <button type="button" className="btn-secondary" onClick={() => setStep(2)}>
                        ← Back
                      </button>
                      <button
                        type="button"
                        className="btn-teal"
                        onClick={() => handleGoToStep4(false)}
                      >
                        Next: Final Review →
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: Final Review & Submit */}
            {step === 4 && (
              <div className="wizard-step-panel">
                <h3 style={{ margin: '0 0 10px', fontSize: '16px' }}>Final Review &amp; Submit</h3>

                <div className="wizard-review-card">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt="Final review upload"
                      className="wizard-review-thumb"
                    />
                  )}
                  <div className="wizard-review-details">
                    <div>
                      <span className="audit-label">Description:</span>{' '}
                      <span>{description.trim()}</span>
                    </div>
                    <div>
                      <span className="audit-label">Location:</span>{' '}
                      <span>
                        {svData?.areaName ? `${svData.areaName} (` : ''}
                        {latitude}, {longitude}
                        {svData?.areaName ? ')' : ''} — Confirmed
                      </span>
                    </div>
                    <div>
                      <span className="audit-label">Duplicate Check:</span>{' '}
                      <span>
                        {confirmSeparateIssue
                          ? 'Confirmed as a separate complaint'
                          : 'No nearby active duplicate found'}
                      </span>
                    </div>
                  </div>
                </div>

                {finalDupPrompt && (
                  <div className="duplicate-alert-banner" style={{ marginTop: '12px' }}>
                    <strong>{finalDupPrompt.message}</strong>
                    <p style={{ margin: '4px 0 8px', fontSize: '13px' }}>
                      A nearby complaint was detected during final verification. Confirm if this is
                      a separate issue:
                    </p>
                    {renderDuplicateMatchesList(finalDupPrompt.matches)}
                    <div className="wizard-actions-bar" style={{ marginTop: '10px' }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setFinalDupPrompt(null)}
                        disabled={isLoading}
                      >
                        Return and Review
                      </button>
                      <button
                        type="button"
                        className="btn-teal"
                        onClick={() => submitFinalComplaint(true)}
                        disabled={isLoading}
                      >
                        {isLoading ? 'Submitting...' : 'Continue with Separate Complaint'}
                      </button>
                    </div>
                  </div>
                )}

                {!finalDupPrompt && (
                  <div className="wizard-actions-bar" style={{ marginTop: '14px' }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setStep(3)}
                      disabled={isLoading}
                    >
                      ← Back
                    </button>
                    <button
                      type="button"
                      className="btn-teal"
                      onClick={() => submitFinalComplaint(false)}
                      disabled={isLoading}
                    >
                      {isLoading ? 'Submitting...' : 'Submit Complaint'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
