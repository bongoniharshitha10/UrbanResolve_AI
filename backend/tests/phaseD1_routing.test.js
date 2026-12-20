const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');

const Complaint = require('../models/Complaint');
const cloudinaryService = require('../config/cloudinary');
const aiService = require('../services/aiService');
const routingService = require('../services/routingService');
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

function buildComplaintForm({ category = 'Roads & Footpaths' } = {}) {
  const form = new FormData();
  form.append('image', new Blob([VALID_JPEG_BUFFER], { type: 'image/jpeg' }), 'issue.jpg');
  form.append('description', 'Civic issue report for routing test');
  form.append('category', category);
  form.append('severity', 'Medium');
  form.append('latitude', '12.9716');
  form.append('longitude', '77.5946');
  return form;
}

describe('Phase D1: Department, Ward and Zone Routing', () => {
  describe('routingService unit tests', () => {
    it('maps all four primary civic categories to deterministic municipal departments', () => {
      assert.equal(
        routingService.resolveDepartment('Roads & Footpaths'),
        'Roads / Public Works Department'
      );
      assert.equal(
        routingService.resolveDepartment('Garbage & Solid Waste'),
        'Sanitation Department'
      );
      assert.equal(
        routingService.resolveDepartment('Street Lighting'),
        'Electrical Department'
      );
      assert.equal(
        routingService.resolveDepartment('Drainage & Water Supply'),
        'Water Supply / Drainage Department'
      );
    });

    it('falls back safely to General Municipal Department for unknown or empty categories', () => {
      assert.equal(
        routingService.resolveDepartment('Unknown Civic Category'),
        'General Municipal Department'
      );
      assert.equal(routingService.resolveDepartment(''), 'General Municipal Department');
      assert.equal(routingService.resolveDepartment(null), 'General Municipal Department');
    });

    it('returns explicit Unassigned ward and zone when no boundary data is configured', () => {
      const result = routingService.resolveWardAndZone(12.9716, 77.5946);
      assert.deepEqual(result, { ward: 'Unassigned', zone: 'Unassigned' });
    });

    it('handles invalid coordinates safely without throwing', () => {
      assert.deepEqual(routingService.resolveWardAndZone(95, 77.5), {
        ward: 'Unassigned',
        zone: 'Unassigned',
      });
      assert.deepEqual(routingService.resolveWardAndZone(12.9, 190), {
        ward: 'Unassigned',
        zone: 'Unassigned',
      });
      assert.deepEqual(routingService.resolveWardAndZone(NaN, undefined), {
        ward: 'Unassigned',
        zone: 'Unassigned',
      });
    });

    it('identifies ward and zone when authoritative GeoJSON boundaries are supplied', () => {
      const sampleBoundaries = [
        {
          type: 'Feature',
          properties: { ward: 'Ward 42', zone: 'Central Zone' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [77.5, 12.9],
                [77.7, 12.9],
                [77.7, 13.05],
                [77.5, 13.05],
                [77.5, 12.9],
              ],
            ],
          },
        },
      ];
      assert.deepEqual(
        routingService.resolveWardAndZone(12.9716, 77.5946, { boundaries: sampleBoundaries }),
        { ward: 'Ward 42', zone: 'Central Zone' }
      );
      assert.deepEqual(
        routingService.resolveWardAndZone(13.5, 77.5946, { boundaries: sampleBoundaries }),
        { ward: 'Unassigned', zone: 'Unassigned' }
      );
    });
  });

  describe('createComplaint routing integration', () => {
    let app;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalFind = Complaint.find;
    const originalSave = Complaint.prototype.save;
    const originalUpload = cloudinaryService.uploadComplaintImage;
    const originalDetect = aiService.detectCivicIssue;
    const originalRouteComplaint = routingService.routeComplaint;

    let citizenToken;

    before(() => {
      process.env.JWT_SECRET = 'test_secret_for_phase_d1';
      citizenToken = jwt.sign(
        { userId: '507f1f77bcf86cd799439011', role: 'citizen' },
        process.env.JWT_SECRET
      );
      app = express();
      app.use(express.json());
      app.use('/api/complaints', complaintRoutes);
    });

    afterEach(() => {
      Complaint.find = originalFind;
      Complaint.prototype.save = originalSave;
      cloudinaryService.uploadComplaintImage = originalUpload;
      aiService.detectCivicIssue = originalDetect;
      routingService.routeComplaint = originalRouteComplaint;
    });

    const setupBaseMocks = () => {
      Complaint.find = () => ({ select: async () => [] });
      cloudinaryService.uploadComplaintImage = async () => ({
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/urbanresolve/complaints/d1.jpg',
        publicId: 'urbanresolve/complaints/d1',
        format: 'jpg',
        width: 640,
        height: 480,
        bytes: 12345,
        uploadedAt: new Date('2026-12-20T00:00:00.000Z'),
      });
      Complaint.prototype.save = async function () {
        return this;
      };
    };

    it('populates department, ward, and zone on creation while preserving citizen category', async () => {
      setupBaseMocks();
      aiService.detectCivicIssue = async () => ({
        available: true,
        supportsCivicDetection: true,
        primaryIssue: 'garbage',
        mappedCategory: 'Garbage & Solid Waste',
        confidence: 0.9,
        aiSeverity: 'Medium',
        severityScore: 5.2,
        severityExplanation: 'Garbage detected.',
        detections: [],
        modelVersion: 'urbanresolve_yolov8s_best.pt',
      });

      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm({ category: 'Street Lighting' }),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.category, 'Street Lighting');
      assert.equal(res.data.complaint.department, 'Electrical Department');
      assert.equal(res.data.complaint.ward, 'Unassigned');
      assert.equal(res.data.complaint.zone, 'Unassigned');
      assert.equal(res.data.complaint.aiDetection.suggestedCategory, 'Garbage & Solid Waste');
    });

    it('saves complaint normally even if routingService.routeComplaint throws', async () => {
      setupBaseMocks();
      aiService.detectCivicIssue = async () => ({ available: false, supportsCivicDetection: false });
      routingService.routeComplaint = () => {
        throw new Error('Unexpected routing error');
      };

      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm({ category: 'Drainage & Water Supply' }),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.category, 'Drainage & Water Supply');
      assert.equal(res.data.complaint.department, 'General Municipal Department');
      assert.equal(res.data.complaint.ward, 'Unassigned');
      assert.equal(res.data.complaint.zone, 'Unassigned');

      if (originalJwtSecret !== undefined) {
        process.env.JWT_SECRET = originalJwtSecret;
      }
    });
  });
});
