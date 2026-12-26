const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const gisService = require('../services/gisService');
const routingService = require('../services/routingService');

describe('Hyderabad GHMC GIS Ward/Zone Routing', () => {
  const originalBoundaryEnv = process.env.WARD_ZONE_BOUNDARIES_PATH;

  afterEach(() => {
    if (originalBoundaryEnv === undefined) {
      delete process.env.WARD_ZONE_BOUNDARIES_PATH;
    } else {
      process.env.WARD_ZONE_BOUNDARIES_PATH = originalBoundaryEnv;
    }
    gisService.clearGisCache();
  });

  it('resolves GHMC ward and zone for in-boundary Hyderabad coordinates (17.3226, 78.5627)', () => {
    delete process.env.WARD_ZONE_BOUNDARIES_PATH;
    const result = routingService.routeComplaint({
      category: 'Roads & Footpaths',
      latitude: 17.3226,
      longitude: 78.5627,
    });

    assert.equal(result.department, 'Roads / Public Works Department');
    assert.equal(result.ward, 'Ward 14 BN Reddy Nagar');
    assert.equal(result.zone, 'Greater Hyderabad Municipal Corporation East Zone');
  });

  it('returns Unassigned / Unassigned for outside-GHMC coordinates (17.1974, 78.5978)', () => {
    delete process.env.WARD_ZONE_BOUNDARIES_PATH;
    const result = routingService.routeComplaint({
      category: 'Garbage & Solid Waste',
      latitude: 17.1974,
      longitude: 78.5978,
    });

    assert.equal(result.department, 'Sanitation Department');
    assert.equal(result.ward, 'Unassigned');
    assert.equal(result.zone, 'Unassigned');
  });

  it('returns Unassigned / Unassigned for invalid coordinates', () => {
    for (const [lat, lng] of [
      [NaN, 78.5627],
      [17.3226, NaN],
      [95, 78.5627],
      [17.3226, 200],
      ['17.3226', '78.5627'],
      [null, null],
    ]) {
      const res = gisService.resolveWardAndZone(lat, lng);
      assert.deepEqual(res, { ward: 'Unassigned', zone: 'Unassigned' });
    }
  });

  it('falls back safely to Unassigned when boundary files are missing or invalid JSON', () => {
    const missing = gisService.resolveWardAndZone(17.3226, 78.5627, {
      wardsPath: path.join(os.tmpdir(), 'does-not-exist-wards.geojson'),
      zonesPath: path.join(os.tmpdir(), 'does-not-exist-zones.geojson'),
    });
    assert.deepEqual(missing, { ward: 'Unassigned', zone: 'Unassigned' });

    const invalidFile = path.join(os.tmpdir(), `invalid-gis-${Date.now()}.json`);
    fs.writeFileSync(invalidFile, '{not valid json', 'utf8');
    try {
      process.env.WARD_ZONE_BOUNDARIES_PATH = invalidFile;
      const invalidRes = gisService.resolveWardAndZone(17.3226, 78.5627);
      assert.deepEqual(invalidRes, { ward: 'Unassigned', zone: 'Unassigned' });
    } finally {
      fs.unlinkSync(invalidFile);
    }
  });

  it('supports WARD_ZONE_BOUNDARIES_PATH override and Polygon / MultiPolygon geometries', () => {
    const polygonAndMulti = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { ward: 'Custom Ward A', zone: 'Custom Zone 1' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [78.0, 17.0],
                [78.1, 17.0],
                [78.1, 17.1],
                [78.0, 17.1],
                [78.0, 17.0],
              ],
            ],
          },
        },
        {
          type: 'Feature',
          properties: { name: 'MultiPolygon Ward B' },
          geometry: {
            type: 'MultiPolygon',
            coordinates: [
              [
                [
                  [78.2, 17.2],
                  [78.3, 17.2],
                  [78.3, 17.3],
                  [78.2, 17.3],
                  [78.2, 17.2],
                ],
              ],
            ],
          },
        },
      ],
    };

    const customFile = path.join(os.tmpdir(), `custom-gis-${Date.now()}.geojson`);
    fs.writeFileSync(customFile, JSON.stringify(polygonAndMulti), 'utf8');
    try {
      process.env.WARD_ZONE_BOUNDARIES_PATH = customFile;
      assert.deepEqual(gisService.resolveWardAndZone(17.05, 78.05), {
        ward: 'Custom Ward A',
        zone: 'Custom Zone 1',
      });
      assert.deepEqual(gisService.resolveWardAndZone(17.25, 78.25), {
        ward: 'MultiPolygon Ward B',
        zone: 'MultiPolygon Ward B',
      });
    } finally {
      fs.unlinkSync(customFile);
    }
  });

  it('preserves existing department routing behavior across all categories', () => {
    assert.equal(routingService.resolveDepartment('Roads & Footpaths'), 'Roads / Public Works Department');
    assert.equal(routingService.resolveDepartment('Garbage & Solid Waste'), 'Sanitation Department');
    assert.equal(routingService.resolveDepartment('Street Lighting'), 'Electrical Department');
    assert.equal(routingService.resolveDepartment('Drainage & Water Supply'), 'Water Supply / Drainage Department');
    assert.equal(routingService.resolveDepartment('Other'), 'General Municipal Department');
  });
});
