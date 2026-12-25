const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const aiService = require('../services/aiService');
const cloudinaryService = require('../config/cloudinary');
const routingService = require('../services/routingService');
const Complaint = require('../models/Complaint');
const { createComplaint } = require('../controllers/complaintController');

function createMockReqRes({ user, body = {}, file } = {}) {
  const req = { user, body, file };
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
  return { req, res };
}

describe('AI Detection Reliability Audit', () => {
  const originalFind = Complaint.find;
  const originalFindOne = Complaint.findOne;
  const originalSave = Complaint.prototype.save;
  const originalUpload = cloudinaryService.uploadComplaintImage;
  const originalDeleteImage = cloudinaryService.deleteCloudinaryImage;
  const originalDetect = aiService.detectCivicIssue;
  const originalResolveDepartmentAsync = routingService.resolveDepartmentAsync;
  const originalResolveAreaName = routingService.resolveAreaName;

  afterEach(() => {
    Complaint.find = originalFind;
    Complaint.findOne = originalFindOne;
    Complaint.prototype.save = originalSave;
    cloudinaryService.uploadComplaintImage = originalUpload;
    cloudinaryService.deleteCloudinaryImage = originalDeleteImage;
    aiService.detectCivicIssue = originalDetect;
    routingService.resolveDepartmentAsync = originalResolveDepartmentAsync;
    routingService.resolveAreaName = originalResolveAreaName;
  });

  it('maps all six civic classes (including case/whitespace variants) to backend categories', () => {
    const expected = {
      pothole: 'Roads & Footpaths',
      road_damage: 'Roads & Footpaths',
      garbage: 'Garbage & Solid Waste',
      water_leakage: 'Drainage & Water Supply',
      drainage_issue: 'Drainage & Water Supply',
      broken_streetlight: 'Street Lighting',
    };

    for (const [cls, cat] of Object.entries(expected)) {
      assert.equal(aiService.mapCivicClassToCategory(cls), cat);
      assert.equal(aiService.mapCivicClassToCategory(` ${cls.toUpperCase()} `), cat);
      assert.equal(aiService.mapCivicClassToCategory(cls.replace('_', ' ')), cat);
    }

    assert.equal(aiService.mapCivicClassToCategory('car'), null);
    assert.equal(aiService.mapCivicClassToCategory(null), null);
  });

  it('distinguishes issue_detected, no_issue_detected, unsupported_model, and unavailable in aiService', async () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    const detected = await aiService.detectCivicIssue(buf, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          success: true,
          supports_civic_detection: true,
          primary_issue: 'pothole',
          top_confidence: 0.62,
          ai_severity: 'Medium',
          severity_score: 4.1,
          severity_explanation: 'Advisory severity Medium',
          detections: [{ class_name: 'pothole', confidence: 0.62, bbox: [10, 10, 100, 100] }],
          model_version: 'urbanresolve_yolov8n_best.pt',
        }),
      }),
    });
    assert.equal(detected.status, 'issue_detected');
    assert.equal(detected.mappedCategory, 'Roads & Footpaths');

    const empty = await aiService.detectCivicIssue(buf, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          success: true,
          supports_civic_detection: true,
          primary_issue: null,
          top_confidence: null,
          ai_severity: null,
          severity_score: null,
          severity_explanation: 'No civic issue detections found.',
          detections: [],
          model_version: 'urbanresolve_yolov8n_best.pt',
        }),
      }),
    });
    assert.equal(empty.status, 'no_issue_detected');
    assert.equal(empty.primaryIssue, null);

    const unsupported = await aiService.detectCivicIssue(buf, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          success: true,
          supports_civic_detection: false,
          detections: [{ class_name: 'person', confidence: 0.9, bbox: [0, 0, 50, 50] }],
          model_version: 'yolov8n.pt',
        }),
      }),
    });
    assert.equal(unsupported.status, 'unsupported_model');
    assert.equal(unsupported.supportsCivicDetection, false);

    const invalidJson = await aiService.detectCivicIssue(buf, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      }),
    });
    assert.equal(invalidJson.status, 'unavailable');
    assert.equal(invalidJson.available, false);
    assert.equal(invalidJson.error, 'Invalid JSON response from AI service');

    const missingBuf = await aiService.detectCivicIssue(Buffer.alloc(0));
    assert.equal(missingBuf.status, 'unavailable');
    assert.equal(missingBuf.available, false);
  });

  it('preserves citizen category and records aiAnalysisStatus without blocking on AI failure', async () => {
    const citizenId = new mongoose.Types.ObjectId().toString();
    const emptyQueryResult = Promise.resolve([]);
    emptyQueryResult.select = () => emptyQueryResult;
    emptyQueryResult.limit = () => emptyQueryResult;
    Complaint.find = () => emptyQueryResult;
    Complaint.findOne = () => Promise.resolve(null);
    Complaint.prototype.save = async function () {
      return this;
    };
    cloudinaryService.deleteCloudinaryImage = async () => ({ result: 'ok' });
    cloudinaryService.uploadComplaintImage = async () => ({
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg',
      publicId: 'sample',
      format: 'jpg',
      width: 640,
      height: 480,
      bytes: 1234,
    });
    routingService.resolveDepartmentAsync = async () => 'Roads & Public Works';
    routingService.resolveAreaName = async () => 'LB Nagar';

    const baseReq = {
      user: { userId: citizenId, role: 'citizen' },
      body: {
        description: 'Large waterlogged pothole near main road',
        category: 'Other',
        latitude: '17.3457',
        longitude: '78.5522',
      },
      file: {
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        mimetype: 'image/jpeg',
        originalname: 'issue.jpg',
      },
    };

    // 1. Issue detected: citizen category 'Other' preserved, suggestedCategory set
    aiService.detectCivicIssue = async () => ({
      available: true,
      supportsCivicDetection: true,
      status: 'issue_detected',
      primaryIssue: 'pothole',
      mappedCategory: 'Roads & Footpaths',
      confidence: 0.42,
      aiSeverity: 'Medium',
      severityScore: 3.4,
      severityExplanation: 'Advisory severity Medium',
      detections: [{ className: 'pothole', confidence: 0.42, bbox: [10, 20, 120, 140] }],
      modelVersion: 'urbanresolve_yolov8n_best.pt',
    });
    const callDetected = createMockReqRes(baseReq);
    await createComplaint(callDetected.req, callDetected.res);
    assert.equal(callDetected.res.statusCode, 201);
    assert.equal(callDetected.res.body.complaint.category, 'Other');
    assert.equal(callDetected.res.body.complaint.aiAnalysisStatus, 'issue_detected');
    assert.equal(callDetected.res.body.complaint.aiDetection.suggestedCategory, 'Roads & Footpaths');

    // 2. Unsupported model: aiAnalysisStatus='unsupported_model', aiDetection omitted
    aiService.detectCivicIssue = async () => ({
      available: true,
      supportsCivicDetection: false,
      status: 'unsupported_model',
      modelVersion: 'yolov8n.pt',
    });
    const callUnsupported = createMockReqRes(baseReq);
    await createComplaint(callUnsupported.req, callUnsupported.res);
    assert.equal(callUnsupported.res.statusCode, 201);
    assert.equal(callUnsupported.res.body.complaint.aiAnalysisStatus, 'unsupported_model');
    assert.equal(callUnsupported.res.body.complaint.aiDetection?.supportsCivicDetection, undefined);
    assert.equal(callUnsupported.res.body.complaint.aiDetection?.primaryIssue, undefined);

    // 3. AI unavailable: aiAnalysisStatus='unavailable', submission succeeds
    aiService.detectCivicIssue = async () => {
      throw new Error('ECONNREFUSED');
    };
    const callUnavailable = createMockReqRes(baseReq);
    await createComplaint(callUnavailable.req, callUnavailable.res);
    assert.equal(callUnavailable.res.statusCode, 201);
    assert.equal(callUnavailable.res.body.complaint.aiAnalysisStatus, 'unavailable');
    assert.equal(callUnavailable.res.body.complaint.aiDetection?.supportsCivicDetection, undefined);
    assert.equal(callUnavailable.res.body.complaint.aiDetection?.primaryIssue, undefined);
  });
});
