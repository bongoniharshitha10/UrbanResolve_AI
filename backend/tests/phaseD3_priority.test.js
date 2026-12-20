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
const priorityService = require('../services/priorityService');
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
  const rawBody = method === 'GET' ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body), 'utf8');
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
      if (rawBody.length > 0) {
        PassThrough.prototype.push.call(req, rawBody);
      }
      PassThrough.prototype.push.call(req, null);
    });
  });
}

describe('Phase D3: Complaint Priority Calculation', () => {
  describe('priorityService unit tests', () => {
    const fixedNow = new Date('2026-12-20T12:00:00.000Z');

    it('1, 2 & 3. ranks Critical > High > Medium > Low severity', () => {
      const crit = priorityService.calculatePriority({ aiSeverity: 'Critical', supportCount: 0, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const high = priorityService.calculatePriority({ aiSeverity: 'High', supportCount: 0, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const med = priorityService.calculatePriority({ aiSeverity: 'Medium', supportCount: 0, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const low = priorityService.calculatePriority({ aiSeverity: 'Low', supportCount: 0, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });

      assert.equal(crit.priorityScore > high.priorityScore, true);
      assert.equal(high.priorityScore > med.priorityScore, true);
      assert.equal(med.priorityScore > low.priorityScore, true);
      assert.equal(crit.priorityLevel, 'Critical');
      assert.equal(high.priorityLevel, 'High');
      assert.equal(med.priorityLevel, 'Medium');
      assert.equal(low.priorityLevel, 'Low');
    });

    it('4 & 5. increases priority with community support and caps support contribution', () => {
      const base = priorityService.calculatePriority({ aiSeverity: 'Medium', supportCount: 0, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const s2 = priorityService.calculatePriority({ aiSeverity: 'Medium', supportCount: 2, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const s10 = priorityService.calculatePriority({ aiSeverity: 'Medium', supportCount: 10, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const s500 = priorityService.calculatePriority({ aiSeverity: 'Medium', supportCount: 500, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });

      assert.equal(s2.priorityScore > base.priorityScore, true);
      assert.equal(s10.priorityScore > s2.priorityScore, true);
      assert.equal(s500.breakdown.supportPoints, priorityService.MAX_SUPPORT_CONTRIBUTION);
      assert.equal(s10.breakdown.supportPoints, s500.breakdown.supportPoints);
    });

    it('6 & 7. increases priority for older unresolved complaints and caps waiting contribution', () => {
      const fresh = priorityService.calculatePriority({ aiSeverity: 'Low', supportCount: 0, createdAt: fixedNow, status: 'Reported' }, { now: fixedNow });
      const fiveDaysOld = new Date(fixedNow.getTime() - 5 * 86400000);
      const hundredDaysOld = new Date(fixedNow.getTime() - 100 * 86400000);

      const d5 = priorityService.calculatePriority({ aiSeverity: 'Low', supportCount: 0, createdAt: fiveDaysOld, status: 'Reported' }, { now: fixedNow });
      const d100 = priorityService.calculatePriority({ aiSeverity: 'Low', supportCount: 0, createdAt: hundredDaysOld, status: 'Reported' }, { now: fixedNow });
      const resolvedOld = priorityService.calculatePriority({ aiSeverity: 'Low', supportCount: 0, createdAt: hundredDaysOld, status: 'Resolved' }, { now: fixedNow });

      assert.equal(d5.priorityScore > fresh.priorityScore, true);
      assert.equal(d100.breakdown.waitingPoints, priorityService.MAX_WAITING_CONTRIBUTION);
      assert.equal(resolvedOld.breakdown.waitingPoints, 0);
    });

    it('8, 9 & 11. handles missing AI severity, invalid/missing dates, and legacy complaints safely', () => {
      const missingAll = priorityService.calculatePriority({}, { now: fixedNow });
      assert.equal(missingAll.priorityScore, priorityService.NEUTRAL_SEVERITY_SCORE);
      assert.equal(missingAll.priorityLevel, 'Medium');

      const badDate = priorityService.calculatePriority({ aiSeverity: 'High', createdAt: 'not-a-date', supportCount: -5 }, { now: fixedNow });
      assert.equal(badDate.breakdown.waitingPoints, 0);
      assert.equal(badDate.breakdown.supportPoints, 0);
      assert.equal(badDate.priorityScore, priorityService.SEVERITY_WEIGHTS.High);
    });
  });

  describe('Controller & Officer Queue priority integration', () => {
    let app;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalFind = Complaint.find;
    const originalFindById = Complaint.findById;
    const originalSave = Complaint.prototype.save;
    const originalUpload = cloudinaryService.uploadComplaintImage;
    const originalDetect = aiService.detectCivicIssue;

    const citizenAId = new mongoose.Types.ObjectId().toString();
    const citizenBId = new mongoose.Types.ObjectId().toString();
    let citizenAToken;
    let citizenBToken;
    let officerToken;

    before(() => {
      process.env.JWT_SECRET = 'test_secret_for_phase_d3';
      citizenAToken = jwt.sign({ userId: citizenAId, role: 'citizen' }, process.env.JWT_SECRET);
      citizenBToken = jwt.sign({ userId: citizenBId, role: 'citizen' }, process.env.JWT_SECRET);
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

    it('calculates initial priority on createComplaint without overwriting category or status', async () => {
      Complaint.find = () => ({ select: async () => [] });
      cloudinaryService.uploadComplaintImage = async () => ({
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/urbanresolve/complaints/d3.jpg',
        publicId: 'urbanresolve/complaints/d3',
        format: 'jpg',
        width: 640,
        height: 480,
        bytes: 12345,
        uploadedAt: new Date('2026-12-20T00:00:00.000Z'),
      });
      aiService.detectCivicIssue = async () => ({
        available: true,
        supportsCivicDetection: true,
        primaryIssue: 'pothole',
        mappedCategory: 'Roads & Footpaths',
        confidence: 0.94,
        aiSeverity: 'Critical',
        severityScore: 9.0,
        severityExplanation: 'Severe hazard.',
        detections: [{ className: 'pothole', confidence: 0.94, bbox: [10, 10, 300, 300] }],
        modelVersion: 'urbanresolve_yolov8s_best.pt',
      });
      Complaint.prototype.save = async function () {
        return this;
      };

      const form = new FormData();
      form.append('image', new Blob([VALID_JPEG_BUFFER], { type: 'image/jpeg' }), 'road.jpg');
      form.append('description', 'Huge pothole');
      form.append('category', 'Other');
      form.append('severity', 'Low');
      form.append('latitude', '12.9716');
      form.append('longitude', '77.5946');

      const res = await dispatchMultipart(app, { token: citizenAToken, formData: form });
      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.category, 'Other');
      assert.equal(res.data.complaint.status, 'Reported');
      assert.equal(res.data.complaint.priorityScore, 60);
      assert.equal(res.data.complaint.priorityLevel, 'Critical');
    });

    it('10. recalculates complaint priority when a citizen supports an existing complaint', async () => {
      const complaintId = new mongoose.Types.ObjectId().toString();
      const doc = {
        _id: complaintId,
        citizen: citizenAId,
        aiSeverity: 'Medium',
        supportCount: 0,
        supporters: [],
        createdAt: new Date(),
        status: 'Reported',
        priorityScore: 26,
        priorityLevel: 'Medium',
        save: async function () {
          return this;
        },
      };
      Complaint.findById = async () => doc;

      const res = await dispatchJson(app, {
        path: `/api/complaints/${complaintId}/support`,
        token: citizenBToken,
      });

      assert.equal(res.status, 200);
      assert.equal(res.data.supportCount, 1);
      assert.equal(res.data.priorityScore, 32.5);
      assert.equal(res.data.priorityLevel, 'Medium');
      assert.equal(doc.priorityScore, 32.5);
    });

    it('12. sorts officer queue by priorityScore descending, then createdAt ascending', async () => {
      let capturedSort = null;
      const orderedMockQueue = [
        { _id: 'c1', priorityScore: 75, createdAt: '2026-12-19T10:00:00.000Z' },
        { _id: 'c2', priorityScore: 44, createdAt: '2026-12-18T10:00:00.000Z' },
        { _id: 'c3', priorityScore: 44, createdAt: '2026-12-20T10:00:00.000Z' },
      ];
      Complaint.find = () => ({
        sort: async (sortSpec) => {
          capturedSort = sortSpec;
          return orderedMockQueue;
        },
      });

      const res = await dispatchJson(app, {
        method: 'GET',
        path: '/api/complaints/officer/queue',
        token: officerToken,
      });

      assert.equal(res.status, 200);
      assert.deepEqual(capturedSort, { priorityScore: -1, createdAt: 1 });
      assert.equal(res.data.length, 3);
      assert.equal(res.data[0]._id, 'c1');

      if (originalJwtSecret !== undefined) {
        process.env.JWT_SECRET = originalJwtSecret;
      }
    });
  });
});
