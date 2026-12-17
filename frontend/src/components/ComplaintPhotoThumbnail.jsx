import React, { useState } from 'react';

export default function ComplaintPhotoThumbnail({ imageUrl, alt = 'Complaint photograph' }) {
  const [hasError, setHasError] = useState(false);

  if (!imageUrl) return null;

  return (
    <div className="complaint-photo-container">
      {!hasError ? (
        <a
          href={imageUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="complaint-photo-link"
          title="Open full photograph in new tab"
        >
          <img
            src={imageUrl}
            alt={alt}
            className="complaint-photo-thumb"
            loading="lazy"
            onError={() => setHasError(true)}
          />
        </a>
      ) : (
        <div className="complaint-photo-fallback">
          <span>🖼️ Photo preview unavailable</span>
        </div>
      )}
    </div>
  );
}
