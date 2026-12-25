const fs = require('fs');

const DEFAULT_DEPARTMENT = 'General Municipal Department';
const UNASSIGNED_VALUE = 'Unassigned';

const CATEGORY_TO_DEPARTMENT = Object.freeze({
  'Roads & Footpaths': 'Roads / Public Works Department',
  'Garbage & Solid Waste': 'Sanitation Department',
  'Street Lighting': 'Electrical Department',
  'Drainage & Water Supply': 'Water Supply / Drainage Department',
  'Traffic & Signage': 'Traffic & Signage Department',
  'Parks & Public Spaces': 'Parks & Horticulture Department',
  Other: DEFAULT_DEPARTMENT,
});

const resolveDepartment = (category) => {
  if (typeof category !== 'string' || !category.trim()) {
    return DEFAULT_DEPARTMENT;
  }
  const trimmed = category.trim();
  return CATEGORY_TO_DEPARTMENT[trimmed] || DEFAULT_DEPARTMENT;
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

/**
 * Ray-casting point-in-ring check for GeoJSON [lng, lat] coordinate rings.
 */
const pointInRing = (lng, lat, ring) => {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
};

const pointInGeometry = (lng, lat, geometry) => {
  if (!geometry || !Array.isArray(geometry.coordinates)) return false;
  if (geometry.type === 'Polygon') {
    const [outer, ...holes] = geometry.coordinates;
    if (!pointInRing(lng, lat, outer)) return false;
    return !holes.some((hole) => pointInRing(lng, lat, hole));
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some(([outer, ...holes]) => {
      if (!pointInRing(lng, lat, outer)) return false;
      return !holes.some((hole) => pointInRing(lng, lat, hole));
    });
  }
  return false;
};

/**
 * Load optional authoritative GeoJSON ward/zone boundaries if configured via
 * WARD_ZONE_BOUNDARIES_PATH. Returns null when no boundary file is configured.
 */
const loadConfiguredBoundaries = () => {
  const filePath = process.env.WARD_ZONE_BOUNDARIES_PATH;
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return null;
  }
  try {
    const raw = fs.readFileSync(filePath.trim(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.features) ? parsed.features : null;
  } catch {
    return null;
  }
};

/**
 * Identify ward and zone from complaint coordinates using authoritative GIS
 * boundary features when available; otherwise return explicit 'Unassigned'.
 */
const resolveWardAndZone = (latitude, longitude, options = {}) => {
  if (!isValidCoordinates(latitude, longitude)) {
    return { ward: UNASSIGNED_VALUE, zone: UNASSIGNED_VALUE };
  }

  const features = Array.isArray(options.boundaries)
    ? options.boundaries
    : loadConfiguredBoundaries();

  if (!features || features.length === 0) {
    return { ward: UNASSIGNED_VALUE, zone: UNASSIGNED_VALUE };
  }

  for (const feature of features) {
    if (pointInGeometry(longitude, latitude, feature?.geometry)) {
      const props = feature.properties || {};
      const ward = typeof props.ward === 'string' && props.ward.trim() ? props.ward.trim() : UNASSIGNED_VALUE;
      const zone = typeof props.zone === 'string' && props.zone.trim() ? props.zone.trim() : UNASSIGNED_VALUE;
      return { ward, zone };
    }
  }

  return { ward: UNASSIGNED_VALUE, zone: UNASSIGNED_VALUE };
};

/**
 * Compute deterministic department, ward, and zone routing for a complaint
 * using the citizen-selected category and coordinates.
 */
const routeComplaint = ({ category, latitude, longitude } = {}, options = {}) => {
  const department = resolveDepartment(category);
  const { ward, zone } = resolveWardAndZone(latitude, longitude, options);
  return { department, ward, zone };
};

/**
 * Extract only coarse area/neighborhood/locality name from reverse geocoding
 * address components (never house numbers or private street addresses).
 */
const extractAreaLabel = (address) => {
  if (!address || typeof address !== 'object') return null;
  const primary =
    address.suburb ||
    address.neighbourhood ||
    address.quarter ||
    address.city_district ||
    address.village ||
    address.town ||
    address.city ||
    address.county;
  const secondary = address.city || address.town || address.state_district;

  if (typeof primary === 'string' && primary.trim()) {
    const p = primary.trim();
    if (typeof secondary === 'string' && secondary.trim() && secondary.trim() !== p) {
      return `${p}, ${secondary.trim()}`;
    }
    return p;
  }
  return null;
};

/**
 * Best-effort, non-blocking reverse geocoding for coarse area name.
 * Skipped in test mode unless a custom fetchImpl is provided.
 */
const resolveAreaName = async (latitude, longitude, options = {}) => {
  if (!isValidCoordinates(latitude, longitude)) {
    return null;
  }
  const hasCustomFetch = typeof options.fetchImpl === 'function';
  if (!hasCustomFetch && (process.env.NODE_ENV === 'test' || process.env.DISABLE_REVERSE_GEOCODE === 'true')) {
    return null;
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return null;
  }

  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 3000;
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    latitude
  )}&lon=${encodeURIComponent(longitude)}&zoom=16&addressdetails=1`;

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'UrbanResolveAI/1.0',
        Accept: 'application/json',
      },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!response || !response.ok) {
      return null;
    }
    const data = await response.json();
    return extractAreaLabel(data?.address);
  } catch {
    return null;
  }
};

/**
 * Format a privacy-safe public location label for the citizen community feed.
 * Never returns raw latitude/longitude coordinates.
 */
const formatCommunityLocation = (complaint = {}) => {
  const area = typeof complaint.areaName === 'string' ? complaint.areaName.trim() : '';
  if (area && area !== UNASSIGNED_VALUE) {
    return area;
  }

  const ward = typeof complaint.ward === 'string' ? complaint.ward.trim() : '';
  const zone = typeof complaint.zone === 'string' ? complaint.zone.trim() : '';
  const hasWard = Boolean(ward && ward !== UNASSIGNED_VALUE);
  const hasZone = Boolean(zone && zone !== UNASSIGNED_VALUE);

  if (hasWard && hasZone) {
    return `${ward}, ${zone}`;
  }
  if (hasWard) {
    return ward;
  }
  if (hasZone) {
    return zone;
  }
  return 'Location unavailable';
};

const resolveDepartmentAsync = async (category, options = {}) => {
  const fallback = resolveDepartment(category);
  if (typeof category !== 'string' || !category.trim()) {
    return fallback;
  }
  const trimmed = category.trim();
  try {
    const Department = options.DepartmentModel || require('../models/Department');
    if (typeof Department?.findOne === 'function') {
      const matched = await Department.findOne({
        isActive: true,
        categories: trimmed,
      });
      if (matched && typeof matched.name === 'string' && matched.name.trim()) {
        return matched.name.trim();
      }
    }
  } catch {
    // Fallback to deterministic mapping if DB lookup is unavailable
  }
  return fallback;
};

module.exports = {
  CATEGORY_TO_DEPARTMENT,
  DEFAULT_DEPARTMENT,
  UNASSIGNED_VALUE,
  resolveDepartment,
  resolveDepartmentAsync,
  resolveWardAndZone,
  routeComplaint,
  resolveAreaName,
  formatCommunityLocation,
};
