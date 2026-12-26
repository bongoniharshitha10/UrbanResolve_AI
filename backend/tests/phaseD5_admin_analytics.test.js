const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const adminRoutes = require('../routes/adminRoutes');

async function dispatchJson(app, { method = 'GET', path, token }) {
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
      PassThrough.prototype.push.call(req, null);
    });
  });
}

describe('Phase D5: Admin Dashboard & Analytics', () => {
  let app;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalAggregate = Complaint.aggregate;
  const originalFind = Complaint.find;
  const originalCountDocuments = Complaint.countDocuments;

  let adminToken;
  let officerToken;
  let citizenToken;

  before(() => {
    process.env.JWT_SECRET = 'test_secret_for_phase_d5';
    adminToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'admin' },
      process.env.JWT_SECRET
    );
    officerToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'officer' },
      process.env.JWT_SECRET
    );
    citizenToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'citizen' },
      process.env.JWT_SECRET
    );

    app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
  });

  afterEach(() => {
    Complaint.aggregate = originalAggregate;
    Complaint.find = originalFind;
    Complaint.countDocuments = originalCountDocuments;
  });

  it('1, 2, 3 & 4. allows admin access and denies citizen, officer, and unauthenticated requests', async () => {
    Complaint.aggregate = async () => [{}];

    const unauthRes = await dispatchJson(app, { path: '/api/admin/analytics' });
    assert.equal(unauthRes.status, 401);

    const citizenRes = await dispatchJson(app, { path: '/api/admin/analytics', token: citizenToken });
    assert.equal(citizenRes.status, 403);

    const officerRes = await dispatchJson(app, { path: '/api/admin/analytics', token: officerToken });
    assert.equal(officerRes.status, 403);

    const listCitizenRes = await dispatchJson(app, { path: '/api/admin/complaints', token: citizenToken });
    assert.equal(listCitizenRes.status, 403);

    const adminRes = await dispatchJson(app, { path: '/api/admin/analytics', token: adminToken });
    assert.equal(adminRes.status, 200);
  });

  it('5. returns safe zero statistics when database collection is empty', async () => {
    Complaint.aggregate = async () => [
      {
        overview: [],
        resolutionTime: [],
        byStatus: [],
        byDepartment: [],
        byPriority: [],
        byCategory: [],
        byWard: [],
        byZone: [],
      },
    ];

    const res = await dispatchJson(app, { path: '/api/admin/analytics', token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.data.summary.totalComplaints, 0);
    assert.equal(res.data.summary.pendingComplaints, 0);
    assert.equal(res.data.summary.resolvedComplaints, 0);
    assert.equal(res.data.summary.duplicateFlaggedComplaints, 0);
    assert.equal(res.data.summary.totalSupportCount, 0);
    assert.equal(res.data.summary.averageResolutionHours, null);
    assert.deepEqual(res.data.breakdowns.byDepartment, []);
  });

  it('6, 7, 8, 9 & 12. returns accurate status, department, category, priority, duplicate, resolution-time, and legacy fallbacks', async () => {
    Complaint.aggregate = async () => [
      {
        overview: [
          {
            totalComplaints: 10,
            reportedComplaints: 3,
            verifiedComplaints: 2,
            assignedComplaints: 1,
            inProgressComplaints: 1,
            resolvedComplaints: 3,
            duplicateFlaggedComplaints: 2,
            totalSupportCount: 14,
          },
        ],
        resolutionTime: [{ avgHours: 18.46, resolvedWithTimingCount: 3 }],
        byStatus: [
          { _id: 'Reported', count: 3 },
          { _id: 'Resolved', count: 3 },
          { _id: 'Verified', count: 2 },
          { _id: 'Assigned', count: 1 },
          { _id: 'In Progress', count: 1 },
        ],
        byDepartment: [
          { _id: 'Roads / Public Works Department', count: 6 },
          { _id: 'Unassigned', count: 4 },
        ],
        byPriority: [
          { _id: 'High', count: 5 },
          { _id: 'Unassigned', count: 5 },
        ],
        byCategory: [
          { _id: 'Roads & Footpaths', count: 6 },
          { _id: 'Uncategorized', count: 4 },
        ],
        byWard: [{ _id: 'Unassigned', count: 10 }],
        byZone: [{ _id: 'Unassigned', count: 10 }],
      },
    ];

    const res = await dispatchJson(app, { path: '/api/admin/analytics', token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.data.summary.totalComplaints, 10);
    assert.equal(res.data.summary.pendingComplaints, 6);
    assert.equal(res.data.summary.inProgressComplaints, 1);
    assert.equal(res.data.summary.resolvedComplaints, 3);
    assert.equal(res.data.summary.duplicateFlaggedComplaints, 2);
    assert.equal(res.data.summary.totalSupportCount, 14);
    assert.equal(res.data.summary.averageResolutionHours, 18.5);
    assert.equal(res.data.breakdowns.byDepartment[1].label, 'Unassigned');
    assert.equal(res.data.breakdowns.byPriority[1].label, 'Unassigned');
  });

  it('10 & 11. supports pagination, sorting, and filter validation on /api/admin/complaints', async () => {
    let capturedFilter = null;
    let capturedSort = null;
    let capturedSkip = null;
    let capturedLimit = null;

    const mockRows = [
      {
        _id: new mongoose.Types.ObjectId().toString(),
        category: 'Roads & Footpaths',
        status: 'Reported',
        department: 'Roads / Public Works Department',
        ward: 'Unassigned',
        zone: 'Unassigned',
        priorityLevel: 'High',
        priorityScore: 44,
        supportCount: 2,
      },
    ];

    Complaint.find = (filter) => {
      capturedFilter = filter;
      return {
        select: () => ({
          sort: (sortSpec) => {
            capturedSort = sortSpec;
            return {
              skip: (skip) => {
                capturedSkip = skip;
                return {
                  limit: async (limit) => {
                    capturedLimit = limit;
                    return mockRows;
                  },
                };
              },
            };
          },
        }),
      };
    };
    Complaint.countDocuments = async () => 25;

    const res = await dispatchJson(app, {
      path: '/api/admin/complaints?page=2&limit=5&status=Reported&priorityLevel=High&isDuplicate=true&sort=priority&startDate=2026-12-01&endDate=2026-12-20',
      token: adminToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.complaints.length, 1);
    assert.deepEqual(res.data.pagination, {
      page: 2,
      limit: 5,
      total: 25,
      totalPages: 5,
      hasNextPage: true,
      hasPrevPage: true,
    });
    assert.equal(capturedFilter.status, 'Reported');
    assert.equal(capturedFilter.priorityLevel, 'High');
    assert.equal(capturedFilter['duplicateCheck.isDuplicate'], true);
    assert.ok(capturedFilter.createdAt.$gte instanceof Date);
    assert.ok(capturedFilter.createdAt.$lte instanceof Date);
    assert.deepEqual(capturedSort, { priorityScore: -1, createdAt: 1 });
    assert.equal(capturedSkip, 5);
    assert.equal(capturedLimit, 5);

    const invalidPageRes = await dispatchJson(app, {
      path: '/api/admin/complaints?page=0',
      token: adminToken,
    });
    assert.equal(invalidPageRes.status, 400);

    const invalidStatusRes = await dispatchJson(app, {
      path: '/api/admin/complaints?status=InvalidStatus',
      token: adminToken,
    });
    assert.equal(invalidStatusRes.status, 400);

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it('13. includes aiAnalysisStatus, aiDetection, and aiSeverity in /api/admin/complaints selection and response', async () => {
    const originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'phase_d5_test_secret';
    const adminToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'admin' },
      process.env.JWT_SECRET
    );

    let capturedSelect = '';
    const mockRows = [
      {
        _id: new mongoose.Types.ObjectId(),
        category: 'Roads & Footpaths',
        aiAnalysisStatus: 'issue_detected',
        aiSeverity: 'High',
        aiDetection: {
          supportsCivicDetection: true,
          primaryIssue: 'pothole',
          confidence: 0.84,
        },
      },
      {
        _id: new mongoose.Types.ObjectId(),
        aiAnalysisStatus: 'no_issue_detected',
        aiDetection: { supportsCivicDetection: true, detections: [] },
      },
      {
        _id: new mongoose.Types.ObjectId(),
        aiAnalysisStatus: 'unavailable',
      },
      {
        _id: new mongoose.Types.ObjectId(),
        aiAnalysisStatus: 'unsupported_model',
      },
    ];

    Complaint.find = () => ({
      select: (fields) => {
        capturedSelect = fields;
        return {
          sort: () => ({
            skip: () => ({
              limit: async () => mockRows,
            }),
          }),
        };
      },
    });
    Complaint.countDocuments = async () => mockRows.length;

    const res = await dispatchJson(app, {
      path: '/api/admin/complaints',
      token: adminToken,
    });

    assert.equal(res.status, 200);
    assert.match(capturedSelect, /\baiAnalysisStatus\b/);
    assert.match(capturedSelect, /\baiDetection\b/);
    assert.match(capturedSelect, /\baiSeverity\b/);
    assert.equal(res.data.complaints.length, 4);
    assert.equal(res.data.complaints[0].aiAnalysisStatus, 'issue_detected');
    assert.equal(res.data.complaints[0].aiDetection.primaryIssue, 'pothole');
    assert.equal(res.data.complaints[1].aiAnalysisStatus, 'no_issue_detected');
    assert.equal(res.data.complaints[2].aiAnalysisStatus, 'unavailable');
    assert.equal(res.data.complaints[3].aiAnalysisStatus, 'unsupported_model');

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });
});
