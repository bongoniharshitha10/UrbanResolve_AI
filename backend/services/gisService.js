const fs = require('fs');
const path = require('path');

const UNASSIGNED_VALUE = 'Unassigned';
const DEFAULT_WARDS_PATH = path.join(__dirname, '..', 'data', 'gis', 'ghmc-wards.geojson');
const DEFAULT_ZONES_PATH = path.join(__dirname, '..', 'data', 'gis', 'ghmc-zones.geojson');

const boundaryCache = new Map();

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

/**
 * Point-in-geometry check supporting GeoJSON Polygon and MultiPolygon.
 */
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
 * Load and cache GeoJSON features from a file path.
 * Returns null if the file is missing, unreadable, or invalid GeoJSON.
 */
const loadGeoJsonFeatures = (filePath) => {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return null;
  }
  const resolved = path.resolve(filePath.trim());
  if (boundaryCache.has(resolved)) {
    return boundaryCache.get(resolved);
  }
  try {
    const raw = fs.readFileSync(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    const features = Array.isArray(parsed?.features) ? parsed.features : null;
    if (features) {
      boundaryCache.set(resolved, features);
    }
    return features;
  } catch {
    return null;
  }
};

const clearGisCache = () => {
  boundaryCache.clear();
};

const pickProperty = (props, keys) => {
  if (!props || typeof props !== 'object') return null;
  for (const key of keys) {
    const val = props[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
};

/**
 * Resolve ward and zone from latitude/longitude.
 * - Uses WARD_ZONE_BOUNDARIES_PATH when explicitly configured.
 * - Otherwise loads and caches GHMC wards & zones GeoJSON files.
 * - Preserves 'Unassigned' for coordinates outside boundaries or invalid/missing data.
 */
const resolveWardAndZone = (latitude, longitude, options = {}) => {
  if (!isValidCoordinates(latitude, longitude)) {
    return { ward: UNASSIGNED_VALUE, zone: UNASSIGNED_VALUE };
  }

  const configuredPath =
    typeof options.boundariesPath === 'string'
      ? options.boundariesPath
      : process.env.WARD_ZONE_BOUNDARIES_PATH;

  if (typeof configuredPath === 'string' && configuredPath.trim()) {
    const features = loadGeoJsonFeatures(configuredPath);
    if (!features || features.length === 0) {
      return { ward: UNASSIGNED_VALUE, zone: UNASSIGNED_VALUE };
    }
    for (const feature of features) {
      if (pointInGeometry(longitude, latitude, feature?.geometry)) {
        const props = feature.properties || {};
        const ward = pickProperty(props, ['ward', 'name']) || UNASSIGNED_VALUE;
        const zone = pickProperty(props, ['zone', 'name']) || UNASSIGNED_VALUE;
        return { ward, zone };
      }
    }
    return { ward: UNASSIGNED_VALUE, zone: UNASSIGNED_VALUE };
  }

  const wardsPath = options.wardsPath || DEFAULT_WARDS_PATH;
  const zonesPath = options.zonesPath || DEFAULT_ZONES_PATH;
  const wardFeatures = loadGeoJsonFeatures(wardsPath);
  const zoneFeatures = loadGeoJsonFeatures(zonesPath);

  let ward = UNASSIGNED_VALUE;
  if (Array.isArray(wardFeatures)) {
    for (const feature of wardFeatures) {
      if (pointInGeometry(longitude, latitude, feature?.geometry)) {
        ward = pickProperty(feature.properties, ['ward', 'name']) || UNASSIGNED_VALUE;
        break;
      }
    }
  }

  let zone = UNASSIGNED_VALUE;
  if (Array.isArray(zoneFeatures)) {
    for (const feature of zoneFeatures) {
      if (pointInGeometry(longitude, latitude, feature?.geometry)) {
        zone = pickProperty(feature.properties, ['zone', 'name']) || UNASSIGNED_VALUE;
        break;
      }
    }
  }

  return { ward, zone };
};

module.exports = {
  UNASSIGNED_VALUE,
  DEFAULT_WARDS_PATH,
  DEFAULT_ZONES_PATH,
  isValidCoordinates,
  pointInRing,
  pointInGeometry,
  loadGeoJsonFeatures,
  clearGisCache,
  resolveWardAndZone,
};
