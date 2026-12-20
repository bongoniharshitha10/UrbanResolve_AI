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

module.exports = {
  CATEGORY_TO_DEPARTMENT,
  DEFAULT_DEPARTMENT,
  UNASSIGNED_VALUE,
  resolveDepartment,
  resolveWardAndZone,
  routeComplaint,
};
