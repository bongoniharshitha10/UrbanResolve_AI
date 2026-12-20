const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const complaintRoutes = require('../routes/complaintRoutes');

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

describe('Phase E2: Citizen Community Complaint Feed', () => {
  let app;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalFind = Complaint.find;
  const originalCountDocuments = Complaint.countDocuments;

  const citizenAId = new mongoose.Types.ObjectId().toString();
  const citizenBId = new mongoose.Types.ObjectId().toString();
  const citizenCId = new mongoose.Types.ObjectId().toString();
  let citizenAToken;
  let officerToken;
  let adminToken;

  before(() => {
    process.env.JWT_SECRET = 'test_secret_for_phase_e2';
    citizenAToken = jwt.sign({ userId: citizenAId, role: 'citizen' }, process.env.JWT_SECRET);
    officerToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'officer' },
      process.env.JWT_SECRET
    );
    adminToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'admin' },
      process.env.JWT_SECRET
    );

    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    Complaint.find = originalFind;
    Complaint.countDocuments = originalCountDocuments;
  });

  it('2, 3 & 4. rejects unauthenticated, officer, and admin access', async () => {
    const unauthRes = await dispatchJson(app, { path: '/api/complaints/community' });
    assert.equal(unauthRes.status, 401);

    const officerRes = await dispatchJson(app, {
      path: '/api/complaints/community',
      token: officerToken,
    });
    assert.equal(officerRes.status, 403);

    const adminRes = await dispatchJson(app, {
      path: '/api/complaints/community',
      token: adminToken,
    });
    assert.equal(adminRes.status, 403);
  });

  it('1, 5, 6, 9, 10 & 11. returns other citizens complaints, excludes own & private fields, preserves support state and legacy defaults', async () => {
    let capturedFilter = null;
    let capturedSelect = null;
    let capturedSort = null;

    const mockDocs = [
      {
        _id: new mongoose.Types.ObjectId().toString(),
        category: 'Roads & Footpaths',
        description: 'Broken pavement near market',
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/pavement.jpg',
        status: 'Reported',
        priorityLevel: 'High',
        priorityScore: 50.5,
        department: 'Roads / Public Works Department',
        ward: 'Unassigned',
        zone: 'Unassigned',
        supportCount: 2,
        supporters: [citizenAId, citizenCId],
        duplicateCheck: { isDuplicate: true, duplicateOf: new mongoose.Types.ObjectId().toString() },
        createdAt: '2026-12-19T10:00:00.000Z',
        // Simulated extra private fields that should not be leaked in mapped output
        citizen: citizenBId,
        location: { type: 'Point', coordinates: [77.59, 12.97] },
      },
      {
        _id: new mongoose.Types.ObjectId().toString(),
        description: 'Legacy complaint without priority or support fields',
        status: 'Verified',
        createdAt: '2026-12-18T10:00:00.000Z',
      },
    ];

    Complaint.find = (filter) => {
      capturedFilter = filter;
      return {
        select: (sel) => {
          capturedSelect = sel;
          return {
            sort: (sortSpec) => {
              capturedSort = sortSpec;
              return {
                skip: () => ({
                  limit: async () => mockDocs,
                }),
              };
            },
          };
        },
      };
    };
    Complaint.countDocuments = async () => 2;

    const res = await dispatchJson(app, {
      path: '/api/complaints/community',
      token: citizenAToken,
    });

    assert.equal(res.status, 200);
    assert.equal(capturedFilter.citizen.$ne, citizenAId);
    assert.deepEqual(capturedFilter.status.$in, ['Reported', 'Verified', 'Assigned', 'In Progress']);
    assert.deepEqual(capturedSort, { priorityScore: -1, createdAt: 1 });
    assert.equal(capturedSelect.includes('citizen'), false);
    assert.equal(capturedSelect.includes('location'), false);

    assert.equal(res.data.complaints.length, 2);

    const first = res.data.complaints[0];
    assert.equal(first.supportedByCurrentUser, true);
    assert.equal(first.supportCount, 2);
    assert.equal(first.citizen, undefined);
    assert.equal(first.supporters, undefined);
    assert.equal(first.location, undefined);
    assert.equal(first.duplicateCheck.isDuplicate, true);

    const legacy = res.data.complaints[1];
    assert.equal(legacy.supportedByCurrentUser, false);
    assert.equal(legacy.priorityLevel, 'Medium');
    assert.equal(legacy.priorityScore, 0);
    assert.equal(legacy.supportCount, 0);
    assert.equal(legacy.department, 'General Municipal Department');
  });

  it('7 & 8. supports pagination, category, and status filters with input validation', async () => {
    let capturedFilter = null;
    let capturedSkip = null;
    let capturedLimit = null;

    Complaint.find = (filter) => {
      capturedFilter = filter;
      return {
        select: () => ({
          sort: () => ({
            skip: (skip) => {
              capturedSkip = skip;
              return {
                limit: async (limit) => {
                  capturedLimit = limit;
                  return [];
                },
              };
            },
          }),
        }),
      };
    };
    Complaint.countDocuments = async () => 15;

    const res = await dispatchJson(app, {
      path: '/api/complaints/community?page=2&limit=5&category=Street%20Lighting&status=Verified',
      token: citizenAToken,
    });

    assert.equal(res.status, 200);
    assert.equal(capturedFilter.category, 'Street Lighting');
    assert.equal(capturedFilter.status, 'Verified');
    assert.equal(capturedSkip, 5);
    assert.equal(capturedLimit, 5);
    assert.deepEqual(res.data.pagination, {
      page: 2,
      limit: 5,
      total: 15,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });

    const badPage = await dispatchJson(app, {
      path: '/api/complaints/community?page=0',
      token: citizenAToken,
    });
    assert.equal(badPage.status, 400);

    const badStatus = await dispatchJson(app, {
      path: '/api/complaints/community?status=FakeStatus',
      token: citizenAToken,
    });
    assert.equal(badStatus.status, 400);

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });
});
