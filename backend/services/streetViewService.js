const STREET_VIEW_METADATA_URL = 'https://maps.googleapis.com/maps/api/streetview/metadata';
const STREET_VIEW_IMAGE_URL = 'https://maps.googleapis.com/maps/api/streetview';
const DEFAULT_TIMEOUT_MS = 6000;
const REFERENCE_DISCLAIMER =
  'Street View imagery is historical reference material only and is not guaranteed live or proof of a complaint.';

const getGoogleMapsApiKey = () => {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  return typeof key === 'string' && key.trim() ? key.trim() : null;
};

const isValidCoordinates = (latitude, longitude) => (
  typeof latitude === 'number' &&
  typeof longitude === 'number' &&
  Number.isFinite(latitude) &&
  Number.isFinite(longitude) &&
  latitude >= -90 &&
  latitude <= 90 &&
  longitude >= -180 &&
  longitude <= 180
);

const buildInteractiveReferenceUrl = (latitude, longitude) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${latitude},${longitude}`;

/**
 * Query Google Street View Static Metadata API for imagery availability
 * without exposing the server API key or downloading/storing imagery.
 */
const checkStreetViewAvailability = async (latitude, longitude, options = {}) => {
  if (!isValidCoordinates(latitude, longitude)) {
    return {
      status: 'error',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      panoId: null,
      referenceUrl: null,
      note: REFERENCE_DISCLAIMER,
      error: 'Invalid or missing complaint coordinates',
    };
  }

  const apiKey = options.apiKey !== undefined ? options.apiKey : getGoogleMapsApiKey();
  if (!apiKey) {
    return {
      status: 'unavailable',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      panoId: null,
      referenceUrl: null,
      note: REFERENCE_DISCLAIMER,
      error: 'Google Maps API key is not configured on the server',
    };
  }

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const params = new URLSearchParams({
    location: `${latitude},${longitude}`,
    source: 'outdoor',
    key: apiKey,
  });

  try {
    const response = await fetchImpl(`${STREET_VIEW_METADATA_URL}?${params.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return {
        status: 'error',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        referenceUrl: null,
        note: REFERENCE_DISCLAIMER,
        error: `Street View metadata request failed with HTTP ${response.status}`,
      };
    }

    const data = await response.json();
    const apiStatus = data && typeof data.status === 'string' ? data.status : '';

    if (apiStatus === 'OK') {
      return {
        status: 'available',
        available: true,
        source: 'google_street_view_static_api',
        imageryDate: typeof data.date === 'string' ? data.date : null,
        panoId: typeof data.pano_id === 'string' ? data.pano_id : null,
        referenceUrl: buildInteractiveReferenceUrl(latitude, longitude),
        note: REFERENCE_DISCLAIMER,
      };
    }

    if (apiStatus === 'ZERO_RESULTS' || apiStatus === 'NOT_FOUND') {
      return {
        status: 'unavailable',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        referenceUrl: null,
        note: 'No Google Street View imagery is available for these coordinates.',
      };
    }

    if (apiStatus === 'REQUEST_DENIED') {
      return {
        status: 'error',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        referenceUrl: null,
        note: REFERENCE_DISCLAIMER,
        error: 'Street View request was denied (check server API key configuration)',
      };
    }

    if (apiStatus === 'OVER_QUERY_LIMIT' || apiStatus === 'OVER_DAILY_LIMIT') {
      return {
        status: 'error',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        referenceUrl: null,
        note: REFERENCE_DISCLAIMER,
        error: 'Street View API quota exceeded',
      };
    }

    return {
      status: 'error',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      panoId: null,
      referenceUrl: null,
      note: REFERENCE_DISCLAIMER,
      error: 'Unexpected Street View metadata response',
    };
  } catch (err) {
    return {
      status: 'error',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      panoId: null,
      referenceUrl: null,
      note: REFERENCE_DISCLAIMER,
      error:
        err && err.name === 'TimeoutError'
          ? 'Street View metadata request timed out'
          : 'Unable to reach Google Street View service',
    };
  }
};

/**
 * Fetch transient Street View Static image bytes server-side for an authorized
 * officer review proxy without exposing the API key or persisting the image.
 */
const fetchStreetViewImageBuffer = async (latitude, longitude, options = {}) => {
  if (!isValidCoordinates(latitude, longitude)) {
    return { ok: false, statusCode: 400, error: 'Invalid or missing complaint coordinates' };
  }

  const apiKey = options.apiKey !== undefined ? options.apiKey : getGoogleMapsApiKey();
  if (!apiKey) {
    return { ok: false, statusCode: 503, error: 'Google Maps API key is not configured on the server' };
  }

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const params = new URLSearchParams({
    size: '640x400',
    location: `${latitude},${longitude}`,
    source: 'outdoor',
    return_error_code: 'true',
    key: apiKey,
  });

  try {
    const response = await fetchImpl(`${STREET_VIEW_IMAGE_URL}?${params.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return {
        ok: false,
        statusCode: response.status === 404 ? 404 : 502,
        error: `Street View image unavailable (HTTP ${response.status})`,
      };
    }
    const contentType = response.headers?.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await response.arrayBuffer());
    return { ok: true, contentType, buffer };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error:
        err && err.name === 'TimeoutError'
          ? 'Street View image request timed out'
          : 'Unable to fetch Street View image',
    };
  }
};

module.exports = {
  REFERENCE_DISCLAIMER,
  getGoogleMapsApiKey,
  isValidCoordinates,
  buildInteractiveReferenceUrl,
  checkStreetViewAvailability,
  fetchStreetViewImageBuffer,
};
