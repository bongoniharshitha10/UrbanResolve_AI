const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const streetViewService = require('../services/streetViewService');
const cloudinaryService = require('../config/cloudinary');
const aiService = require('../services/aiService');
const complaintRoutes = require('../routes/complaintRoutes');

async function dispatchJson(app, { method = 'GET', path, token, body } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = path;
  req.originalUrl = path;
  req.headers = {};
  if (token) {
    req.headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    const payload = Buffer.from(JSON.stringify(body));
    req.headers['content-type'] = 'application/json';
    req.headers['content-length'] = String(payload.length);
    req.end(payload);
  } else {
    req.end();
  }
  const sock = new PassThrough();
  sock.remoteAddress = '127.0.0.1';
  req.connection = sock;
  req.socket = sock;

  return new Promise((resolve, reject) => {
    const chunks = [];
    const headersMap = {};
    let settled = false;
    const res = new EventEmitter();
    res.statusCode = 200;
    res.locals = {};
    res.headersSent = false;
    res.writableEnded = false;
    res.setHeader = (name, val) => {
      headersMap[name.toLowerCase()] = val;
    };
    res.getHeader = (name) => headersMap[name.toLowerCase()];
    res.getHeaders = () => ({ ...headersMap });
    res.hasHeader = (name) => Object.prototype.hasOwnProperty.call(headersMap, name.toLowerCase());
    res.removeHeader = (name) => {
      delete headersMap[name.toLowerCase()];
    };
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        res.setHeader(k, v);
      }
    };
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      res.writableEnded = true;
      if (!settled) {
        settled = true;
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsed = rawBody;
        try {
          parsed = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          // keep raw
        }
        resolve({ status: res.statusCode, body: parsed });
      }
    };
    res.on('error', reject);
    app.handle(req, res, reject);
  });
}

async function dispatchMultipart(app, { path, token, fields = {}, fileBuffer } = {}) {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    formData.append(k, String(v));
  }
  if (fileBuffer) {
    formData.append('image', new Blob([fileBuffer], { type: 'image/jpeg' }), 'pothole.jpg');
  }
  const webReq = new Request(`http://localhost${path}`, {
    method: 'POST',
    body: formData,
  });
  const payload = Buffer.from(await webReq.arrayBuffer());
  const contentType = webReq.headers.get('content-type');

  const req = new PassThrough();
  req.method = 'POST';
  req.url = path;
  req.originalUrl = path;
  req.headers = {
    'content-type': contentType,
    'content-length': String(payload.length),
  };
  if (token) {
    req.headers.authorization = `Bearer ${token}`;
  }
  const sock = new PassThrough();
  sock.remoteAddress = '127.0.0.1';
  req.connection = sock;
  req.socket = sock;

  return new Promise((resolve, reject) => {
    const chunks = [];
    const headersMap = {};
    let settled = false;
    const res = new EventEmitter();
    res.statusCode = 200;
    res.locals = {};
    res.headersSent = false;
    res.writableEnded = false;
    res.setHeader = (name, val) => {
      headersMap[name.toLowerCase()] = val;
    };
    res.getHeader = (name) => headersMap[name.toLowerCase()];
    res.getHeaders = () => ({ ...headersMap });
    res.hasHeader = (name) => Object.prototype.hasOwnProperty.call(headersMap, name.toLowerCase());
    res.removeHeader = (name) => {
      delete headersMap[name.toLowerCase()];
    };
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        res.setHeader(k, v);
      }
    };
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      res.writableEnded = true;
      if (!settled) {
        settled = true;
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsed = rawBody;
        try {
          parsed = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          // keep raw
        }
        resolve({ status: res.statusCode, body: parsed });
      }
    };
    res.on('error', reject);
    app.handle(req, res, reject);
    process.nextTick(() => {
      req.push(payload);
      req.push(null);
    });
  });
}

describe('Pre-Submission Street View, Duplicate Check & Final Safety', () => {
  let app;
  let citizenToken;
  const origCheckSv = streetViewService.checkStreetViewAvailability;
  const origFind = Complaint.find;
  const origSave = Complaint.prototype.save;
  const origUpload = cloudinaryService.uploadComplaintImage;
  const origDetect = aiService.detectCivicIssue;

  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-tests';
    citizenToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'citizen' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    streetViewService.checkStreetViewAvailability = origCheckSv;
    Complaint.find = origFind;
    Complaint.prototype.save = origSave;
    cloudinaryService.uploadComplaintImage = origUpload;
    aiService.detectCivicIssue = origDetect;
  });

  it('1, 2 & 3. handles available Street View, unavailable fallback, and invalid coordinates', async () => {
    const badRes = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/precheck/street-view?latitude=999&longitude=78.5',
      token: citizenToken,
    });
    assert.equal(badRes.status, 400);

    streetViewService.checkStreetViewAvailability = async () => ({
      status: 'available',
      available: true,
      source: 'google_street_view_static_api',
      imageryDate: '2024-03',
      panoId: 'pano-1',
      referenceUrl: 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=17.2,78.6',
      note: 'Historical reference only.',
    });

    const okRes = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/precheck/street-view?latitude=17.2&longitude=78.6',
      token: citizenToken,
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.available, true);
    assert.equal(okRes.body.imageryDate, '2024-03');
    assert.ok(okRes.body.previewImageProxyUrl.includes('/precheck/street-view/image'));

    streetViewService.checkStreetViewAvailability = async () => ({
      status: 'unavailable',
      available: false,
      source: 'google_street_view_static_api',
      imageryDate: null,
      referenceUrl: null,
      note: 'No Google Street View imagery is available for these coordinates.',
    });

    const unavailRes = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/precheck/street-view?latitude=17.2&longitude=78.6',
      token: citizenToken,
    });
    assert.equal(unavailRes.status, 200);
    assert.equal(unavailRes.body.available, false);
    assert.equal(unavailRes.body.previewImageProxyUrl, null);
  });

  it('6, 7 & 9. checks nearby active duplicates within 100m, excludes Withdrawn, and hides private info', async () => {
    let capturedQuery = null;
    Complaint.find = (q) => {
      capturedQuery = q;
      return {
        select: async () => [],
      };
    };

    const noneRes = await dispatchJson(app, {
      method: 'POST',
      path: '/api/complaints/precheck/duplicates',
      token: citizenToken,
      body: { latitude: 17.2, longitude: 78.6 },
    });
    assert.equal(noneRes.status, 200);
    assert.equal(noneRes.body.hasDuplicates, false);
    assert.deepEqual(capturedQuery.status.$in, ['Reported', 'Verified', 'Assigned', 'In Progress']);

    const dupId = new mongoose.Types.ObjectId();
    Complaint.find = () => ({
      select: async () => [
        {
          _id: dupId,
          category: 'Roads & Footpaths',
          description: 'Deep pothole near gate',
          status: 'Reported',
          areaName: 'Ibrahimpatnam, Hyderabad',
          location: { type: 'Point', coordinates: [78.6003, 17.2002] },
          citizen: new mongoose.Types.ObjectId(),
          createdAt: new Date(),
        },
      ],
    });

    const matchRes = await dispatchJson(app, {
      method: 'POST',
      path: '/api/complaints/precheck/duplicates',
      token: citizenToken,
      body: { latitude: 17.2, longitude: 78.6 },
    });
    assert.equal(matchRes.status, 200);
    assert.equal(matchRes.body.hasDuplicates, true);
    assert.equal(matchRes.body.matches.length, 1);
    assert.equal(matchRes.body.matches[0].areaLabel, 'Ibrahimpatnam, Hyderabad');
    assert.equal(typeof matchRes.body.matches[0].distanceMeters, 'number');
    assert.equal(matchRes.body.matches[0].citizen, undefined);
  });

  it('11, 12 & 14. returns 409 before Cloudinary upload when confirmSeparateIssue=require_confirmation, and saves on confirmSeparateIssue=true', async () => {
    const validJpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    let uploadCalls = 0;
    cloudinaryService.uploadComplaintImage = async () => {
      uploadCalls += 1;
      return {
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/pothole.jpg',
        public_id: 'urbanresolve/complaints/pothole',
      };
    };
    aiService.detectCivicIssue = async () => ({
      available: true,
      supportsCivicDetection: true,
      primaryIssue: 'pothole',
      mappedCategory: 'Roads & Footpaths',
      confidence: 0.88,
      detections: [{ className: 'pothole', confidence: 0.88, bbox: [10, 10, 100, 100] }],
      aiSeverity: 'High',
      severityScore: 7.5,
      severityExplanation: 'Detected pothole',
      modelVersion: 'urbanresolve_yolov8n_best.pt',
    });

    const dupId = new mongoose.Types.ObjectId();
    Complaint.find = () => ({
      select: async () => [
        {
          _id: dupId,
          category: 'Roads & Footpaths',
          status: 'Reported',
          description: 'Nearby pothole',
          areaName: 'Ibrahimpatnam',
          location: { type: 'Point', coordinates: [78.6, 17.2] },
          createdAt: new Date(),
        },
      ],
    });
    Complaint.prototype.save = async function () {
      this._id = new mongoose.Types.ObjectId();
      return this;
    };

    const blockedRes = await dispatchMultipart(app, {
      path: '/api/complaints',
      token: citizenToken,
      fileBuffer: validJpeg,
      fields: {
        description: 'Pothole near main road',
        latitude: '17.2',
        longitude: '78.6',
        confirmSeparateIssue: 'require_confirmation',
      },
    });
    assert.equal(blockedRes.status, 409);
    assert.equal(blockedRes.body.code, 'DUPLICATE_CONFIRMATION_REQUIRED');
    assert.equal(uploadCalls, 0);

    const confirmedRes = await dispatchMultipart(app, {
      path: '/api/complaints',
      token: citizenToken,
      fileBuffer: validJpeg,
      fields: {
        description: 'Pothole near main road',
        latitude: '17.2',
        longitude: '78.6',
        confirmSeparateIssue: 'true',
      },
    });
    assert.equal(confirmedRes.status, 201);
    assert.equal(uploadCalls, 1);
    assert.equal(confirmedRes.body.isDuplicateFlagged, true);
    assert.equal(confirmedRes.body.complaint.aiDetection.primaryIssue, 'pothole');
  });

  it('Hyderabad 17.1964, 78.5972 preserves exact coords/panoId and rejects distant MP panorama fallback', async () => {
    let seenLat = null;
    let seenLng = null;
    streetViewService.checkStreetViewAvailability = async (lat, lng) => {
      seenLat = lat;
      seenLng = lng;
      return {
        status: 'available',
        available: true,
        source: 'google_street_view_static_api',
        imageryDate: '2018-04',
        panoId: 'HYD_PANO_123',
        referenceUrl: streetViewService.buildInteractiveReferenceUrl(lat, lng, 'HYD_PANO_123'),
        note: streetViewService.REFERENCE_DISCLAIMER,
      };
    };

    const hydRes = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/precheck/street-view?latitude=17.1964&longitude=78.5972',
      token: citizenToken,
    });
    assert.equal(hydRes.status, 200);
    assert.equal(seenLat, 17.1964);
    assert.equal(seenLng, 78.5972);
    assert.equal(hydRes.body.panoId, 'HYD_PANO_123');
    assert.ok(hydRes.body.previewImageProxyUrl.includes('latitude=17.1964&longitude=78.5972'));
    assert.ok(hydRes.body.previewImageProxyUrl.includes('pano=HYD_PANO_123'));
    assert.ok(hydRes.body.referenceUrl.includes('viewpoint=17.1964,78.5972&pano=HYD_PANO_123'));

    // Restore real checkStreetViewAvailability and mock distant MP location returned for Hyderabad query
    streetViewService.checkStreetViewAvailability = origCheckSv;
    const distantRes = await origCheckSv(17.1964, 78.5972, {
      apiKey: 'test-key',
      fetchImpl: async (url) => {
        assert.ok(url.includes('location=17.1964%2C78.5972'));
        assert.ok(url.includes('radius=100'));
        return {
          ok: true,
          json: async () => ({
            status: 'OK',
            date: '2020-01',
            pano_id: 'MP_FAR_PANO',
            location: { lat: 22.0533, lng: 78.9381 },
          }),
        };
      },
    });
    assert.equal(distantRes.available, false);
    assert.equal(distantRes.status, 'unavailable');
    assert.equal(distantRes.referenceUrl, null);
  });

  it('selects newest nearby panorama within 250m without moving target coordinates', async () => {
    const res = await origCheckSv(17.196624, 78.59873, {
      apiKey: 'test-key',
      fetchImpl: async (url) => {
        if (url.includes('location=17.196624%2C78.59873')) {
          return {
            ok: true,
            json: async () => ({
              status: 'OK',
              date: '2017-08',
              pano_id: 'OLDER_2017_PANO',
              location: { lat: 17.1965, lng: 78.59836 },
            }),
          };
        }
        if (url.includes('78.59753')) {
          return {
            ok: true,
            json: async () => ({
              status: 'OK',
              date: '2018-04',
              pano_id: 'NEWER_2018_PANO',
              location: { lat: 17.196413, lng: 78.597251 },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ status: 'ZERO_RESULTS' }),
        };
      },
    });
    assert.equal(res.available, true);
    assert.equal(res.imageryDate, '2018-04');
    assert.equal(res.panoId, 'NEWER_2018_PANO');
    assert.ok(res.distanceMeters <= 250);
    assert.ok(res.referenceUrl.includes('viewpoint=17.196624,78.59873&pano=NEWER_2018_PANO'));
  });

  it('excludes user-contributed CAoS/third-party indoor photo spheres and returns unavailable fallback', async () => {
    const res = await origCheckSv(17.196658, 78.59816, {
      apiKey: 'test-key',
      fetchImpl: async (url) => {
        assert.ok(url.includes('source=outdoor'));
        return {
          ok: true,
          json: async () => ({
            status: 'OK',
            date: '2017-08',
            pano_id: 'CAoSFkNJSE0wb2dLRUlDQWdJQ0VzUFNkTVE.',
            copyright: '© Fazeel Usmani',
            location: { lat: 17.196331, lng: 78.598501 },
          }),
        };
      },
    });
    assert.equal(res.available, false);
    assert.equal(res.status, 'unavailable');
    assert.equal(res.panoId, null);
    assert.equal(res.referenceUrl, null);
    assert.match(res.note, /user-contributed photo spheres/i);
  });
});
