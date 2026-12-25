const STREET_VIEW_METADATA_URL = 'https://maps.googleapis.com/maps/api/streetview/metadata';
const STREET_VIEW_IMAGE_URL = 'https://maps.googleapis.com/maps/api/streetview';
const DEFAULT_TIMEOUT_MS = 6000;
const MAX_PANO_DISTANCE_METERS = 250;
const NEARBY_OFFSET_DEG = 0.0012; // ~133m cardinal probe to discover newer panoramas within 250m
const REFERENCE_DISCLAIMER =
  'Street View imagery is historical reference material only and is not guaranteed live or proof of a complaint.';

const parseDateRank = (dateStr) => {
  if (typeof dateStr !== 'string') return '';
  const trimmed = dateStr.trim();
  return /^\d{4}(-\d{2})?$/.test(trimmed) ? trimmed : '';
};

const isUserContributedPhotoSphere = (cand) => {
  const panoId = typeof cand?.pano_id === 'string' ? cand.pano_id : '';
  const copyright = typeof cand?.copyright === 'string' ? cand.copyright.trim() : '';
  // Google user/business-contributed photo spheres use CAoS... IDs and/or non-Google copyright
  // and frequently depict indoor rooms/buildings even when source=outdoor is requested.
  if (panoId.startsWith('CAoS')) {
    return true;
  }
  if (copyright && !/^©?\s*(\d{4}\s+)?Google$/i.test(copyright)) {
    return true;
  }
  return false;
};

const fetchMetadataCandidate = async (qLat, qLng, radius, apiKey, fetchImpl, timeoutMs) => {
  const params = new URLSearchParams({
    location: `${qLat},${qLng}`,
    radius: String(radius),
    source: 'outdoor',
    key: apiKey,
  });
  const response = await fetchImpl(`${STREET_VIEW_METADATA_URL}?${params.toString()}`, {
    method: 'GET',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response || !response.ok) {
    return { httpError: response ? response.status : 502 };
  }
  const data = await response.json();
  return { data };
};

const haversineMeters = (lat1, lng1, lat2, lng2) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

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

const buildInteractiveReferenceUrl = (latitude, longitude, panoId = null) => {
  const base = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${latitude},${longitude}`;
  return panoId ? `${base}&pano=${encodeURIComponent(panoId)}` : base;
};

/**
 * Query Google Street View Static Metadata API for imagery availability
 * without exposing the server API key or downloading/storing imagery.
 * Evaluates nearby cardinal candidates within maxDistanceMeters to pick the
 * newest verified panorama when available, without moving complaint coordinates.
 */
const checkStreetViewAvailability = async (latitude, longitude, options = {}) => {
  if (!isValidCoordinates(latitude, longitude)) {
    return {
      status: 'error',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      panoId: null,
      distanceMeters: null,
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
      distanceMeters: null,
      referenceUrl: null,
      note: REFERENCE_DISCLAIMER,
      error: 'Google Maps API key is not configured on the server',
    };
  }

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const maxDist = Number.isFinite(options.maxDistanceMeters)
    ? options.maxDistanceMeters
    : MAX_PANO_DISTANCE_METERS;
  const includeNearbySearch = options.searchNearby !== false;

  try {
    const primaryRes = await fetchMetadataCandidate(
      latitude,
      longitude,
      100,
      apiKey,
      fetchImpl,
      timeoutMs
    );

    if (primaryRes.httpError) {
      return {
        status: 'error',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        distanceMeters: null,
        referenceUrl: null,
        note: REFERENCE_DISCLAIMER,
        error: `Street View metadata request failed with HTTP ${primaryRes.httpError}`,
      };
    }

    const data = primaryRes.data;
    const apiStatus = data && typeof data.status === 'string' ? data.status : '';

    if (apiStatus === 'REQUEST_DENIED') {
      return {
        status: 'error',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        distanceMeters: null,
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
        distanceMeters: null,
        referenceUrl: null,
        note: REFERENCE_DISCLAIMER,
        error: 'Street View API quota exceeded',
      };
    }

    if (apiStatus !== 'OK' && apiStatus !== 'ZERO_RESULTS' && apiStatus !== 'NOT_FOUND') {
      return {
        status: 'error',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        distanceMeters: null,
        referenceUrl: null,
        note: REFERENCE_DISCLAIMER,
        error: 'Unexpected Street View metadata response',
      };
    }

    const rawCandidates = [];
    if (apiStatus === 'OK') {
      rawCandidates.push(data);
    }

    if (includeNearbySearch) {
      const offsets = [
        [NEARBY_OFFSET_DEG, 0],
        [-NEARBY_OFFSET_DEG, 0],
        [0, NEARBY_OFFSET_DEG],
        [0, -NEARBY_OFFSET_DEG],
      ];
      const nearbyResults = await Promise.all(
        offsets.map(([dLat, dLng]) =>
          fetchMetadataCandidate(
            Number((latitude + dLat).toFixed(6)),
            Number((longitude + dLng).toFixed(6)),
            100,
            apiKey,
            fetchImpl,
            timeoutMs
          ).catch(() => null)
        )
      );
      for (const res of nearbyResults) {
        if (res && res.data && res.data.status === 'OK') {
          rawCandidates.push(res.data);
        }
      }
    }

    const validCandidates = [];
    const seenPanos = new Set();
    let rejectedThirdPartyCount = 0;
    for (const cand of rawCandidates) {
      if (isUserContributedPhotoSphere(cand)) {
        rejectedThirdPartyCount += 1;
        continue;
      }

      const panoLat = cand?.location?.lat;
      const panoLng = cand?.location?.lng;
      const dist =
        typeof panoLat === 'number' && typeof panoLng === 'number'
          ? Math.round(haversineMeters(latitude, longitude, panoLat, panoLng))
          : 0;

      if (dist > maxDist) {
        continue;
      }

      const panoId = typeof cand.pano_id === 'string' ? cand.pano_id : null;
      const dedupKey = panoId || `${panoLat},${panoLng},${cand.date || ''}`;
      if (seenPanos.has(dedupKey)) {
        continue;
      }
      seenPanos.add(dedupKey);

      validCandidates.push({
        panoId,
        date: typeof cand.date === 'string' ? cand.date : null,
        dateRank: parseDateRank(cand.date),
        distanceMeters: dist,
      });
    }

    if (validCandidates.length === 0) {
      return {
        status: 'unavailable',
        available: false,
        source: 'google_street_view_static_api',
        imageryDate: null,
        panoId: null,
        distanceMeters: null,
        referenceUrl: null,
        note:
          rejectedThirdPartyCount > 0
            ? 'No official Google Street View road imagery is available near these coordinates (nearby user-contributed photo spheres were excluded as they may be indoor or unrelated). Please verify the location manually using the citizen photograph.'
            : 'No Google Street View imagery is available near these exact coordinates.',
      };
    }

    validCandidates.sort((a, b) => {
      if (b.dateRank !== a.dateRank) {
        return b.dateRank.localeCompare(a.dateRank);
      }
      return a.distanceMeters - b.distanceMeters;
    });

    const best = validCandidates[0];
    return {
      status: 'available',
      available: true,
      source: 'google_street_view_static_api',
      imageryDate: best.date,
      panoId: best.panoId,
      distanceMeters: best.distanceMeters,
      referenceUrl: buildInteractiveReferenceUrl(latitude, longitude, best.panoId),
      note: REFERENCE_DISCLAIMER,
    };
  } catch (err) {
    return {
      status: 'error',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      panoId: null,
      distanceMeters: null,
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
    source: 'outdoor',
    return_error_code: 'true',
    key: apiKey,
  });
  if (typeof options.panoId === 'string' && options.panoId.trim()) {
    params.set('pano', options.panoId.trim());
  } else {
    params.set('location', `${latitude},${longitude}`);
    params.set('radius', '100');
  }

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
