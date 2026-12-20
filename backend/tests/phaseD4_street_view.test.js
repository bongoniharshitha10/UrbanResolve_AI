const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const streetViewService = require('../services/streetViewService');
const complaintRoutes = require('../routes/complaintRoutes');

async function dispatchRequest(app, { method = 'GET', path, token }) {
  const req = new PassThrough();
  req.method = method;
  req.url = path;
  req.originalUrl = path;
  req.headers = {};
  if (token) {
    req.headers.authorization = `Bearer ${token}`;
  }
  req.connection = {};
  req.socket = { remoteAddress: '127.0.0.1' };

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
      return res;
    };
    res.write = (chunk, encoding) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return true;
    };
    res.end = (chunk, encoding) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      res.headersSent = true;
      res.writableEnded = true;
      if (!settled) {
        settled = true;
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        res.emit('finish');
        resolve({ status: res.statusCode, data: json, text, buffer: buf, headers: headersMap });
      }
      return res;
    };

    app(req, res, (err) => {
      if (err && !settled) {
        settled = true;
        reject(err);
      }
    });

    setImmediate(() => {
      PassThrough.prototype.push.call(req, null);
    });
  });
}

describe('Phase D4: Google Street View / 360° Location Verification', () => {
  let app;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalMapsKey = process.env.GOOGLE_MAPS_API_KEY;
  const originalFindById = Complaint.findById;
  const originalFetch = global.fetch;

  let citizenToken;
  let officerToken;

  before(() => {
    process.env.JWT_SECRET = 'test_secret_for_phase_d4';
    citizenToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'citizen' },
      process.env.JWT_SECRET
    );
    officerToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'officer' },
      process.env.JWT_SECRET
    );

    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    Complaint.findById = originalFindById;
    global.fetch = originalFetch;
    if (originalMapsKey === undefined) {
      delete process.env.GOOGLE_MAPS_API_KEY;
    } else {
      process.env.GOOGLE_MAPS_API_KEY = originalMapsKey;
    }
  });

  const makeMockComplaint = (overrides = {}) => ({
    _id: new mongoose.Types.ObjectId().toString(),
    status: 'Reported',
    category: 'Roads & Footpaths',
    department: 'Roads / Public Works Department',
    priorityScore: 44,
    priorityLevel: 'High',
    location: { type: 'Point', coordinates: [77.5946, 12.9716] },
    save: async function () {
      return this;
    },
    ...overrides,
  });

  it('1, 11, 12 & 13. returns available Street View metadata for officer without auto-verifying or leaking API key', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'FAKE_SECRET_GOOGLE_KEY_DO_NOT_LEAK';
    const doc = makeMockComplaint();
    Complaint.findById = async () => doc;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        status: 'OK',
        date: '2024-11',
        pano_id: 'pano_xyz_123',
      }),
    });

    const res = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'available');
    assert.equal(res.data.available, true);
    assert.equal(res.data.imageryDate, '2024-11');
    assert.equal(res.data.officerImageProxyUrl, `/api/complaints/${doc._id}/street-view/image`);
    assert.match(res.data.referenceUrl, /google\.com\/maps/);
    assert.match(res.data.note, /historical reference/i);
    assert.equal(res.text.includes('FAKE_SECRET_GOOGLE_KEY_DO_NOT_LEAK'), false);
    assert.equal(doc.status, 'Reported');
    assert.equal(doc.locationVerification.verified, false);
    assert.equal(doc.department, 'Roads / Public Works Department');
    assert.equal(doc.priorityScore, 44);
  });

  it('2. handles ZERO_RESULTS (no imagery available) gracefully', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'FAKE_KEY';
    const doc = makeMockComplaint();
    Complaint.findById = async () => doc;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ status: 'ZERO_RESULTS' }),
    });

    const res = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'unavailable');
    assert.equal(res.data.available, false);
    assert.equal(res.data.imageryDate, null);
    assert.equal(res.data.officerImageProxyUrl, null);
  });

  it('3. handles missing GOOGLE_MAPS_API_KEY without crashing', async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    const doc = makeMockComplaint();
    Complaint.findById = async () => doc;

    const res = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'unavailable');
    assert.equal(res.data.available, false);
    assert.match(res.data.error, /not configured/i);
  });

  it('4 & 5. handles REQUEST_DENIED (invalid API key) and OVER_QUERY_LIMIT (quota) safely', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'INVALID_KEY_VALUE';
    const doc = makeMockComplaint();
    Complaint.findById = async () => doc;

    global.fetch = async () => ({
      ok: true,
      json: async () => ({ status: 'REQUEST_DENIED' }),
    });
    const deniedRes = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });
    assert.equal(deniedRes.status, 200);
    assert.equal(deniedRes.data.status, 'error');
    assert.equal(deniedRes.text.includes('INVALID_KEY_VALUE'), false);

    global.fetch = async () => ({
      ok: true,
      json: async () => ({ status: 'OVER_QUERY_LIMIT' }),
    });
    const quotaRes = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });
    assert.equal(quotaRes.status, 200);
    assert.equal(quotaRes.data.status, 'error');
    assert.match(quotaRes.data.error, /quota/i);
  });

  it('6. handles network timeout and connection failures gracefully', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'FAKE_KEY';
    const doc = makeMockComplaint();
    Complaint.findById = async () => doc;

    global.fetch = async () => {
      const err = new Error('Timed out');
      err.name = 'TimeoutError';
      throw err;
    };

    const res = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'error');
    assert.match(res.data.error, /timed out/i);
  });

  it('7 & 8. validates complaint ID (400) and handles missing complaint (404)', async () => {
    const badRes = await dispatchRequest(app, {
      path: '/api/complaints/bad-id/street-view',
      token: officerToken,
    });
    assert.equal(badRes.status, 400);

    Complaint.findById = async () => null;
    const missingId = new mongoose.Types.ObjectId().toString();
    const notFoundRes = await dispatchRequest(app, {
      path: `/api/complaints/${missingId}/street-view`,
      token: officerToken,
    });
    assert.equal(notFoundRes.status, 404);
  });

  it('9. rejects missing or invalid complaint coordinates with 400', async () => {
    const doc = makeMockComplaint({ location: { type: 'Point', coordinates: [250, 12.9] } });
    Complaint.findById = async () => doc;

    const res = await dispatchRequest(app, {
      path: `/api/complaints/${doc._id}/street-view`,
      token: officerToken,
    });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /valid coordinates/i);
  });

  it('10. rejects unauthenticated (401) and citizen (403) access', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    const unauthRes = await dispatchRequest(app, {
      path: `/api/complaints/${id}/street-view`,
    });
    assert.equal(unauthRes.status, 401);

    const citizenRes = await dispatchRequest(app, {
      path: `/api/complaints/${id}/street-view`,
      token: citizenToken,
    });
    assert.equal(citizenRes.status, 403);
  });

  it('14. remains compatible with legacy complaints lacking locationVerification data', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'FAKE_KEY';
    const legacyDoc = makeMockComplaint();
    delete legacyDoc.locationVerification;
    Complaint.findById = async () => legacyDoc;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ status: 'OK', date: '2023-05' }),
    });

    const res = await dispatchRequest(app, {
      path: `/api/complaints/${legacyDoc._id}/street-view`,
      token: officerToken,
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.locationVerification.status, 'available');
    assert.equal(res.data.locationVerification.verified, false);

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });
});
