import React, { useState, useRef } from 'react';

export default function AIDetectionDemo() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [imgDimensions, setImgDimensions] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [detections, setDetections] = useState(null);
  const [inferenceTime, setInferenceTime] = useState(null);
  const fileInputRef = useRef(null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPEG, PNG, WebP).');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError('Selected image exceeds the 5 MB file size limit.');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setError(null);
    setDetections(null);
    setInferenceTime(null);
    setSelectedFile(file);

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  };

  const handleImageLoad = (e) => {
    const { naturalWidth, naturalHeight } = e.target;
    setImgDimensions({ width: naturalWidth, height: naturalHeight });
  };

  const handleClear = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setImgDimensions(null);
    setDetections(null);
    setError(null);
    setInferenceTime(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDetect = async () => {
    if (!selectedFile) {
      setError('Please choose an image before detecting objects.');
      return;
    }

    setIsLoading(true);
    setError(null);
    const startTime = performance.now();

    const formData = new FormData();
    formData.append('image', selectedFile);

    try {
      // First attempt direct local service on port 8000; fallback to Vite proxy /ai-service/detect
      let response;
      try {
        response = await fetch('http://127.0.0.1:8000/detect', {
          method: 'POST',
          body: formData,
        });
      } catch (directErr) {
        // Fallback to proxy
        response = await fetch('/ai-service/detect', {
          method: 'POST',
          body: formData,
        });
      }

      const elapsed = Math.round(performance.now() - startTime);
      setInferenceTime(elapsed);

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const errorMsg = data?.error || `Server responded with status ${response.status}.`;
        setError(errorMsg);
        setDetections(null);
        return;
      }

      if (data && data.success) {
        setDetections(data.detections || []);
      } else {
        setError(data?.error || 'Unknown response from detection service.');
        setDetections(null);
      }
    } catch (err) {
      setError(
        'Unable to connect to the AI Detection Service at http://127.0.0.1:8000. Please ensure the Python service is running.'
      );
      setDetections(null);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="ai-demo-container">
      {/* Header */}
      <header className="header">
        <div className="header-badge">UrbanResolve AI • Computer Vision Foundation</div>
        <h1 className="header-title">Vision Intelligence Demo</h1>
        <p className="header-subtitle">
          Real-time object detection engine utilizing preprocessed imagery and YOLOv8 inference.
        </p>
      </header>

      {/* Model Disclaimer Notice */}
      <div className="disclaimer-banner">
        <div className="disclaimer-icon">ℹ️</div>
        <div className="disclaimer-content">
          <strong>Review Note:</strong> The current detection engine uses a baseline pre-trained{' '}
          <strong>YOLOv8 Nano (COCO-80)</strong> model to demonstrate real-time pipeline inference.
          Civic-specific detection (potholes, road damage, illegal garbage dumping, waterlogging) is
          currently in active development and will be integrated into future iterations.
        </div>
      </div>

      {/* Main Grid */}
      <div className="main-grid">
        {/* Left Column: Upload & Preview */}
        <section className="card upload-card">
          <div className="card-header">
            <h2>1. Image Input &amp; Preview</h2>
            {selectedFile && (
              <button
                type="button"
                className="clear-btn"
                onClick={handleClear}
                disabled={isLoading}
              >
                Clear
              </button>
            )}
          </div>

          <div
            className={`dropzone ${previewUrl ? 'has-preview' : ''}`}
            onClick={() => !previewUrl && fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="file-input-hidden"
              onChange={handleFileChange}
              disabled={isLoading}
            />

            {!previewUrl ? (
              <div className="dropzone-placeholder">
                <div className="upload-icon">📷</div>
                <div className="upload-prompt">
                  <strong>Click to upload an image</strong> or drag and drop
                </div>
                <div className="upload-hint">Supports JPEG, PNG, WebP (Max 5 MB)</div>
              </div>
            ) : (
              <div className="image-preview-wrapper">
                <img
                  src={previewUrl}
                  alt="Upload Preview"
                  className="preview-image"
                  onLoad={handleImageLoad}
                />

                {/* Bounding box visual overlay */}
                {detections &&
                  imgDimensions &&
                  imgDimensions.width > 0 &&
                  imgDimensions.height > 0 && (
                    <div className="bbox-overlay">
                      {detections.map((det, idx) => {
                        const [x1, y1, x2, y2] = det.bbox;
                        // Backend preprocess_image() downscales images > 640px preserving aspect ratio
                        const maxDim = 640;
                        const maxCurrent = Math.max(imgDimensions.width, imgDimensions.height);
                        const inferWidth = maxCurrent > maxDim
                          ? Math.max(1, Math.round(imgDimensions.width * (maxDim / maxCurrent)))
                          : imgDimensions.width;
                        const inferHeight = maxCurrent > maxDim
                          ? Math.max(1, Math.round(imgDimensions.height * (maxDim / maxCurrent)))
                          : imgDimensions.height;
                        const left = (x1 / inferWidth) * 100;
                        const top = (y1 / inferHeight) * 100;
                        const width = ((x2 - x1) / inferWidth) * 100;
                        const height = ((y2 - y1) / inferHeight) * 100;

                        return (
                          <div
                            key={idx}
                            className="bbox-rect"
                            style={{
                              left: `${left}%`,
                              top: `${top}%`,
                              width: `${width}%`,
                              height: `${height}%`,
                            }}
                          >
                            <span className="bbox-label">
                              {det.class_name} ({Math.round(det.confidence * 100)}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            )}
          </div>

          {selectedFile && (
            <div className="file-metadata">
              <span className="meta-name">{selectedFile.name}</span>
              <span className="meta-size">
                {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
              </span>
              {imgDimensions && (
                <span className="meta-dims">
                  {imgDimensions.width} × {imgDimensions.height} px
                </span>
              )}
            </div>
          )}

          <div className="actions">
            <button
              type="button"
              className="detect-button"
              onClick={handleDetect}
              disabled={!selectedFile || isLoading}
            >
              {isLoading ? (
                <>
                  <span className="spinner"></span>
                  Analyzing with YOLOv8...
                </>
              ) : (
                '🔍 Detect Objects'
              )}
            </button>
          </div>
        </section>

        {/* Right Column: Results & Feedback */}
        <section className="card results-card">
          <div className="card-header">
            <h2>2. Detection Results</h2>
            {inferenceTime !== null && (
              <span className="timing-badge">⚡ {inferenceTime} ms</span>
            )}
          </div>

          {/* Error Message */}
          {error && (
            <div className="error-alert">
              <span className="error-icon">⚠️</span>
              <div className="error-text">
                <strong>Error:</strong> {error}
              </div>
            </div>
          )}

          {/* Loading State */}
          {isLoading && (
            <div className="loading-state">
              <div className="loading-spinner-large"></div>
              <p>Preprocessing image to 640px and running YOLOv8 inference...</p>
            </div>
          )}

          {/* Initial Idle State */}
          {!isLoading && !error && detections === null && (
            <div className="empty-state">
              <div className="empty-icon">🏙️</div>
              <h3>Ready for Object Detection</h3>
              <p>
                Upload a municipal street or scene photo on the left, then click{' '}
                <strong>Detect Objects</strong> to analyze visual elements.
              </p>
            </div>
          )}

          {/* Empty Detections State */}
          {!isLoading && !error && detections !== null && detections.length === 0 && (
            <div className="empty-state">
              <div className="empty-icon">🔍</div>
              <h3>No Objects Detected</h3>
              <p>
                The model did not find any recognizable objects with sufficient confidence in this
                image. Try another image with closer framing or better lighting.
              </p>
            </div>
          )}

          {/* Detections Found */}
          {!isLoading && !error && detections !== null && detections.length > 0 && (
            <div className="results-container">
              <div className="results-summary">
                <span className="summary-badge">
                  {detections.length} {detections.length === 1 ? 'object' : 'objects'} detected
                </span>
              </div>

              <div className="detections-list">
                {detections.map((det, idx) => (
                  <div key={idx} className="detection-item">
                    <div className="detection-header">
                      <span className="class-badge">{det.class_name}</span>
                      <span className="confidence-score">
                        {(det.confidence * 100).toFixed(1)}% confidence
                      </span>
                    </div>

                    <div className="confidence-meter">
                      <div
                        className="meter-bar"
                        style={{ width: `${Math.min(100, det.confidence * 100)}%` }}
                      ></div>
                    </div>

                    <div className="bbox-info">
                      <span className="bbox-tag">Bounding Box:</span>
                      <code>[{det.bbox.map((n) => Math.round(n)).join(', ')}]</code>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
