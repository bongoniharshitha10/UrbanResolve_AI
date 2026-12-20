const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');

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

function buildComplaintForm({ category = 'Roads & Footpaths', description = 'Large pothole near junction' } = {}) {
  const form = new FormData();
  form.append('image', new Blob([VALID_JPEG_BUFFER], { type: 'image/jpeg' }), 'road.jpg');
  form.append('description', description);
  form.append('category', category);
  form.append('severity', 'Medium');
  form.append('latitude', '12.9716');
  form.append('longitude', '77.5946');
  return form;
}

describe('Phase C (Steps 2 & 3): Backend AI Service & Controller Integration', () => {
  let app;

  const originalJwtSecret = process.env.JWT_SECRET;
  const originalFind = Complaint.find;
  const originalSave = Complaint.prototype.save;
  const originalUpload = cloudinaryService.uploadComplaintImage;
  const originalDetectCivicIssue = aiService.detectCivicIssue;

  const citizenId = '507f1f77bcf86cd799439011';
  let citizenToken;

  before(() => {
    process.env.JWT_SECRET = 'test_secret_for_phase_c';
    citizenToken = jwt.sign({ userId: citizenId, role: 'citizen' }, process.env.JWT_SECRET);

    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    Complaint.find = originalFind;
    Complaint.prototype.save = originalSave;
    cloudinaryService.uploadComplaintImage = originalUpload;
    aiService.detectCivicIssue = originalDetectCivicIssue;
  });

  const setupBaseMocks = () => {
    Complaint.find = () => ({
      select: async () => [],
    });
    cloudinaryService.uploadComplaintImage = async () => ({
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/urbanresolve/complaints/sample.jpg',
      publicId: 'urbanresolve/complaints/sample',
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

  it('stores civic detection, severity, explanation, and modelVersion on successful detection', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        supports_civic_detection: true,
        primary_issue: 'pothole',
        top_confidence: 0.91,
        ai_severity: 'High',
        severity_score: 7.4,
        severity_explanation: 'Large pothole detected with high confidence.',
        model_version: 'urbanresolve_yolov8s_best.pt',
        detections: [
          { class_name: 'pothole', confidence: 0.91, bbox: [100, 120, 340, 380] },
        ],
      }),
    });

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm({ category: 'Roads & Footpaths' }),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.category, 'Roads & Footpaths');
      assert.equal(res.data.complaint.aiSeverity, 'High');
      assert.equal(res.data.complaint.aiDetection.detectedObject, 'pothole');
      assert.equal(res.data.complaint.aiDetection.primaryIssue, 'pothole');
      assert.equal(res.data.complaint.aiDetection.suggestedCategory, 'Roads & Footpaths');
      assert.equal(res.data.complaint.aiDetection.confidence, 0.91);
      assert.equal(res.data.complaint.aiDetection.severityScore, 7.4);
      assert.equal(
        res.data.complaint.aiDetection.severityExplanation,
        'Large pothole detected with high confidence.'
      );
      assert.equal(res.data.complaint.aiDetection.modelVersion, 'urbanresolve_yolov8s_best.pt');
      assert.equal(res.data.complaint.aiDetection.supportsCivicDetection, true);
      assert.equal(res.data.complaint.aiDetection.detections.length, 1);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('persists multiple detected objects and bounding boxes from Flask', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        supports_civic_detection: true,
        primary_issue: 'road_damage',
        top_confidence: 0.88,
        ai_severity: 'Critical',
        severity_score: 8.6,
        severity_explanation: 'Multiple road hazards detected.',
        model_version: 'urbanresolve_yolov8s_best.pt',
        detections: [
          { class_name: 'road_damage', confidence: 0.88, bbox: [20, 40, 260, 290] },
          { class_name: 'pothole', confidence: 0.81, bbox: [300, 150, 460, 320] },
          { class_name: 'water_leakage', confidence: 0.67, bbox: [50, 300, 220, 440] },
        ],
      }),
    });

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm(),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.aiDetection.detections.length, 3);
      assert.equal(res.data.complaint.aiDetection.detections[1].className, 'pothole');
      assert.deepEqual(res.data.complaint.aiDetection.detections[1].bbox, [300, 150, 460, 320]);
      assert.equal(res.data.complaint.aiSeverity, 'Critical');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('saves complaint cleanly without fabricated severity when zero objects are detected', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        supports_civic_detection: true,
        primary_issue: null,
        top_confidence: null,
        ai_severity: null,
        severity_score: null,
        severity_explanation: 'No civic issues detected.',
        model_version: 'urbanresolve_yolov8s_best.pt',
        detections: [],
      }),
    });

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm(),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.aiDetection.supportsCivicDetection, true);
      assert.equal(res.data.complaint.aiDetection.detections.length, 0);
      assert.equal(res.data.complaint.aiDetection.primaryIssue, undefined);
      assert.equal(res.data.complaint.aiSeverity, undefined);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('ignores generic COCO model predictions when supports_civic_detection is false', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        supports_civic_detection: false,
        primary_issue: null,
        top_confidence: null,
        ai_severity: null,
        model_version: 'yolov8n.pt',
        detections: [{ class_name: 'car', confidence: 0.95, bbox: [10, 10, 200, 200] }],
      }),
    });

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm(),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.aiDetection?.primaryIssue, undefined);
      assert.equal(res.data.complaint.aiDetection?.detectedObject, undefined);
      assert.equal(res.data.complaint.aiDetection?.supportsCivicDetection, undefined);
      assert.deepEqual(res.data.complaint.aiDetection?.detections || [], []);
      assert.equal(res.data.complaint.aiSeverity, undefined);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('saves complaint normally when Flask service is offline', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => {
      const err = new Error('connect ECONNREFUSED 127.0.0.1:8000');
      err.code = 'ECONNREFUSED';
      throw err;
    };

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm(),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.imageUrl.startsWith('https://res.cloudinary.com/'), true);
      assert.equal(res.data.complaint.aiDetection?.primaryIssue, undefined);
      assert.equal(res.data.complaint.aiDetection?.supportsCivicDetection, undefined);
      assert.deepEqual(res.data.complaint.aiDetection?.detections || [], []);
      assert.equal(res.data.complaint.aiSeverity, undefined);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('saves complaint normally when Flask request times out', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => {
      const err = new Error('The operation timed out');
      err.name = 'TimeoutError';
      throw err;
    };

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm(),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.aiDetection?.primaryIssue, undefined);
      assert.equal(res.data.complaint.aiDetection?.detectedObject, undefined);
      assert.equal(res.data.complaint.aiDetection?.supportsCivicDetection, undefined);
      assert.deepEqual(res.data.complaint.aiDetection?.detections || [], []);
      assert.equal(res.data.complaint.aiSeverity, undefined);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('saves complaint normally when Flask returns an invalid or error response', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: false,
      status: 500,
      json: async () => ({ success: false, error: 'Internal server error' }),
    });

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm(),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.aiDetection?.primaryIssue, undefined);
      assert.equal(res.data.complaint.aiDetection?.detectedObject, undefined);
      assert.equal(res.data.complaint.aiDetection?.supportsCivicDetection, undefined);
      assert.deepEqual(res.data.complaint.aiDetection?.detections || [], []);
      assert.equal(res.data.complaint.aiSeverity, undefined);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('saves complaint successfully even if aiService.detectCivicIssue throws unexpectedly', async () => {
    setupBaseMocks();
    aiService.detectCivicIssue = async () => {
      throw new Error('Unexpected AI client crash');
    };

    const res = await dispatchMultipart(app, {
      token: citizenToken,
      formData: buildComplaintForm(),
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.message, 'Complaint created successfully');
    assert.equal(res.data.complaint.aiDetection?.primaryIssue, undefined);
    assert.equal(res.data.complaint.aiDetection?.supportsCivicDetection, undefined);
    assert.equal(res.data.complaint.aiSeverity, undefined);
  });

  it('preserves citizen-selected category without overwriting it with AI suggestion', async () => {
    setupBaseMocks();
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        success: true,
        supports_civic_detection: true,
        primary_issue: 'garbage',
        top_confidence: 0.89,
        ai_severity: 'Medium',
        severity_score: 5.5,
        severity_explanation: 'Garbage pile detected.',
        model_version: 'urbanresolve_yolov8s_best.pt',
        detections: [{ class_name: 'garbage', confidence: 0.89, bbox: [30, 40, 300, 310] }],
      }),
    });

    try {
      const res = await dispatchMultipart(app, {
        token: citizenToken,
        formData: buildComplaintForm({ category: 'Other' }),
      });

      assert.equal(res.status, 201);
      assert.equal(res.data.complaint.category, 'Other');
      assert.equal(res.data.complaint.aiDetection.primaryIssue, 'garbage');
      assert.equal(res.data.complaint.aiDetection.suggestedCategory, 'Garbage & Solid Waste');
    } finally {
      global.fetch = originalFetch;
    }

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });
});
