const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const cloudinaryService = require('../config/cloudinary');
const aiService = require('../services/aiService');
const complaintRoutes = require('../routes/complaintRoutes');

const VALID_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

async function dispatchMultipart(app, { path = '/api/complaints', token, formData }) {
  const webReq = new Request(`http://localhost${path}`, {
    method: 'POST',
    body: formData,
  });

  const rawBody = Buffer.from(await webReq.arrayBuffer());
  const contentType = webReq.headers.get('content-type');

  const req = new PassThrough();
  req.method = 'POST';
  req.url = path;
  req.originalUrl = path;
  req.headers = {
    'content-type': contentType,
    'content-length': String(rawBody.length),
  };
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
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        res.emit('finish');
        resolve({ status: res.statusCode, data: json, text });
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
      PassThrough.prototype.push.call(req, rawBody);
      PassThrough.prototype.push.call(req, null);
    });
  });
}

async function dispatchJson(app, { method = 'POST', path, token, body = {} }) {
  const rawBody = Buffer.from(JSON.stringify(body), 'utf8');
  const req = new PassThrough();
  req.method = method;
  req.url = path;
  req.originalUrl = path;
  req.headers = {
    'content-type': 'application/json',
    'content-length': String(rawBody.length),
  };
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
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        res.emit('finish');
        resolve({ status: res.statusCode, data: json, text });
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
      PassThrough.prototype.push.call(req, rawBody);
      PassThrough.prototype.push.call(req, null);
    });
  });
}

function buildComplaintForm({ category = 'Roads & Footpaths' } = {}) {
  const form = new FormData();
  form.append('image', new Blob([VALID_JPEG_BUFFER], { type: 'image/jpeg' }), 'pothole.jpg');
  form.append('description', 'Pothole near school gate');
  form.append('category', category);
  form.append('severity', 'High');
  form.append('latitude', '12.9716');
  form.append('longitude', '77.5946');
  return form;
}

describe('Phase D2: Duplicate Flagging & Community Support', () => {
  let app;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalFind = Complaint.find;
  const originalFindById = Complaint.findById;
  const originalSave = Complaint.prototype.save;
  const originalUpload = cloudinaryService.uploadComplaintImage;
  const originalDetect = aiService.detectCivicIssue;

  const citizenAId = new mongoose.Types.ObjectId().toString();
  const citizenBId = new mongoose.Types.ObjectId().toString();
  const citizenCId = new mongoose.Types.ObjectId().toString();
  let citizenAToken;
  let citizenBToken;
  let citizenCToken;
  let officerToken;

  before(() => {
    process.env.JWT_SECRET = 'test_secret_for_phase_d2';
    citizenAToken = jwt.sign({ userId: citizenAId, role: 'citizen' }, process.env.JWT_SECRET);
    citizenBToken = jwt.sign({ userId: citizenBId, role: 'citizen' }, process.env.JWT_SECRET);
    citizenCToken = jwt.sign({ userId: citizenCId, role: 'citizen' }, process.env.JWT_SECRET);
    officerToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'officer' },
      process.env.JWT_SECRET
    );

    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    Complaint.find = originalFind;
    Complaint.findById = originalFindById;
    Complaint.prototype.save = originalSave;
    cloudinaryService.uploadComplaintImage = originalUpload;
    aiService.detectCivicIssue = originalDetect;
  });

  const setupCreateMocks = ({ matches = [], aiResponse } = {}) => {
    let capturedQuery = null;
    Complaint.find = (query) => {
      capturedQuery = query;
      return {
        select: async () => matches,
      };
    };
    cloudinaryService.uploadComplaintImage = async () => ({
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/urbanresolve/complaints/d2.jpg',
      publicId: 'urbanresolve/complaints/d2',
      format: 'jpg',
      width: 640,
      height: 480,
      bytes: 12345,
      uploadedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    aiService.detectCivicIssue = async () =>
      aiResponse || {
        available: true,
        supportsCivicDetection: true,
        primaryIssue: 'pothole',
        mappedCategory: 'Roads & Footpaths',
        confidence: 0.92,
        aiSeverity: 'High',
        severityScore: 7.5,
        severityExplanation: 'Deep pothole detected.',
        detections: [{ className: 'pothole', confidence: 0.92, bbox: [10, 20, 200, 220] }],
        modelVersion: 'urbanresolve_yolov8s_best.pt',
      };
    Complaint.prototype.save = async function () {
      return this;
    };
    return { getCapturedQuery: () => capturedQuery };
  };

  it('1. creates complaint with isDuplicate false when no nearby matching complaint exists', async () => {
    setupCreateMocks({ matches: [] });

    const res = await dispatchMultipart(app, {
      token: citizenAToken,
      formData: buildComplaintForm(),
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.isDuplicateFlagged, false);
    assert.deepEqual(res.data.potentialDuplicates, []);
    assert.equal(res.data.complaint.duplicateCheck.isDuplicate, false);
    assert.equal(res.data.complaint.duplicateCheck.duplicateOf, undefined);
  });

  it('2 & 11. flags nearby active matching complaint while preserving AI integration and Phase D1 routing', async () => {
    const existingId = new mongoose.Types.ObjectId().toString();
    const secondId = new mongoose.Types.ObjectId().toString();
    setupCreateMocks({
      matches: [
        { _id: existingId, category: 'Roads & Footpaths', status: 'Reported', description: 'First report' },
        { _id: secondId, category: 'Roads & Footpaths', status: 'Verified', description: 'Second report' },
      ],
    });

    const res = await dispatchMultipart(app, {
      token: citizenAToken,
      formData: buildComplaintForm({ category: 'Roads & Footpaths' }),
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.isDuplicateFlagged, true);
    assert.equal(res.data.potentialDuplicates.length, 2);
    assert.equal(res.data.complaint.duplicateCheck.isDuplicate, true);
    assert.equal(String(res.data.complaint.duplicateCheck.duplicateOf), existingId);
    assert.equal(res.data.complaint.category, 'Roads & Footpaths');
    assert.equal(res.data.complaint.department, 'Roads / Public Works Department');
    assert.equal(res.data.complaint.aiDetection.primaryIssue, 'pothole');
  });

  it('3. does not delete or modify existing matched complaints during duplicate detection', async () => {
    const existingComplaint = {
      _id: new mongoose.Types.ObjectId().toString(),
      category: 'Roads & Footpaths',
      status: 'Assigned',
      description: 'Existing assigned pothole',
    };
    const snapshot = JSON.stringify(existingComplaint);
    setupCreateMocks({ matches: [existingComplaint] });

    const res = await dispatchMultipart(app, {
      token: citizenAToken,
      formData: buildComplaintForm(),
    });

    assert.equal(res.status, 201);
    assert.equal(JSON.stringify(existingComplaint), snapshot);
  });

  it('4. queries only active statuses within 100m so resolved/inactive complaints do not flag new reports', async () => {
    const { getCapturedQuery } = setupCreateMocks({ matches: [] });

    const res = await dispatchMultipart(app, {
      token: citizenAToken,
      formData: buildComplaintForm(),
    });

    assert.equal(res.status, 201);
    const query = getCapturedQuery();
    assert.deepEqual(query.status.$in, ['Reported', 'Verified', 'Assigned', 'In Progress']);
    assert.equal(query.location.$near.$maxDistance, 100);
    assert.equal(query.category, 'Roads & Footpaths');
  });

  it('5, 6 & 7. allows different citizens to support once each and blocks duplicate or self support', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const fakeDoc = {
      _id: complaintId,
      citizen: citizenAId,
      supportCount: 0,
      supporters: [],
      save: async function () {
        return this;
      },
    };
    Complaint.findById = async () => fakeDoc;

    // Self-support blocked
    const selfRes = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
      token: citizenAToken,
    });
    assert.equal(selfRes.status, 400);

    // Citizen B supports
    const resB1 = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
      token: citizenBToken,
    });
    assert.equal(resB1.status, 200);
    assert.equal(resB1.data.supportCount, 1);
    assert.equal(resB1.data.supportedByCurrentUser, true);

    // Citizen B cannot support twice
    const resB2 = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
      token: citizenBToken,
    });
    assert.equal(resB2.status, 409);
    assert.equal(fakeDoc.supportCount, 1);

    // Citizen C can also support
    const resC = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
      token: citizenCToken,
    });
    assert.equal(resC.status, 200);
    assert.equal(resC.data.supportCount, 2);
  });

  it('8. rejects unauthenticated and non-citizen support requests', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const unauthRes = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
    });
    assert.equal(unauthRes.status, 401);

    const officerRes = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
      token: officerToken,
    });
    assert.equal(officerRes.status, 403);
  });

  it('9. handles invalid complaint IDs (400) and missing complaints (404)', async () => {
    const badIdRes = await dispatchJson(app, {
      path: '/api/complaints/not-a-valid-id/support',
      token: citizenBToken,
    });
    assert.equal(badIdRes.status, 400);

    Complaint.findById = async () => null;
    const missingId = new mongoose.Types.ObjectId().toString();
    const notFoundRes = await dispatchJson(app, {
      path: `/api/complaints/${missingId}/support`,
      token: citizenBToken,
    });
    assert.equal(notFoundRes.status, 404);
  });

  it('10. remains compatible with legacy complaint documents missing supportCount and supporters', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const legacyDoc = {
      _id: complaintId,
      citizen: citizenAId,
      save: async function () {
        return this;
      },
    };
    Complaint.findById = async () => legacyDoc;

    const res = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/support`,
      token: citizenBToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.supportCount, 1);
    assert.deepEqual(legacyDoc.supporters, [citizenBId]);

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });
});
