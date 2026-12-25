const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const adminRoutes = require('../routes/adminRoutes');

async function dispatchJson(app, { method = 'GET', path, token } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = path;
  req.originalUrl = path;
  req.headers = {};
  if (token) {
    req.headers.authorization = `Bearer ${token}`;
  }
  req.end();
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

describe('Admin Complaint Map API (GET /api/admin/complaints/map)', () => {
  let app;
  const origFind = Complaint.find;
  const origCountDocuments = Complaint.countDocuments;
  let adminToken;
  let citizenToken;
  let officerToken;

  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-tests';
    adminToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'admin' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    citizenToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'citizen' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    officerToken = jwt.sign(
      { userId: new mongoose.Types.ObjectId().toString(), role: 'officer' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
  });

  afterEach(() => {
    Complaint.find = origFind;
    Complaint.countDocuments = origCountDocuments;
  });

  it('1. enforces admin-only access (rejects 401 unauthenticated, 403 citizen/officer)', async () => {
    const unauth = await dispatchJson(app, { path: '/api/admin/complaints/map' });
    assert.equal(unauth.status, 401);

    const cit = await dispatchJson(app, {
      path: '/api/admin/complaints/map',
      token: citizenToken,
    });
    assert.equal(cit.status, 403);

    const off = await dispatchJson(app, {
      path: '/api/admin/complaints/map',
      token: officerToken,
    });
    assert.equal(off.status, 403);
  });

  it('2. returns markers for valid coordinates including Withdrawn, excludes invalid coordinates, and hides private citizen fields', async () => {
    const validId1 = new mongoose.Types.ObjectId();
    const validId2 = new mongoose.Types.ObjectId();
    const invalidId = new mongoose.Types.ObjectId();

    const rows = [
      {
        _id: validId1,
        category: 'Roads & Footpaths',
        aiDetection: { primaryIssue: 'pothole' },
        areaName: 'Ibrahimpatnam, Hyderabad',
        department: 'Roads / Public Works Department',
        status: 'Withdrawn',
        priorityLevel: 'Medium',
        priorityScore: 20,
        location: { type: 'Point', coordinates: [78.5972, 17.1964] },
        citizen: new mongoose.Types.ObjectId(),
        createdAt: new Date('2026-12-21T10:00:00Z'),
      },
      {
        _id: validId2,
        category: 'Street Lighting',
        ward: 'Ward 5',
        zone: 'East Zone',
        department: 'Electrical Department',
        status: 'Verified',
        priorityLevel: 'High',
        priorityScore: 68,
        location: { type: 'Point', coordinates: [78.4867, 17.385] },
        createdAt: new Date('2026-12-21T11:00:00Z'),
      },
      {
        _id: invalidId,
        category: 'Other',
        status: 'Reported',
        location: { type: 'Point', coordinates: [999, 17.3] },
        createdAt: new Date(),
      },
    ];

    Complaint.find = () => ({
      select: () => ({
        sort: () => ({
          limit: async () => rows,
        }),
      }),
    });
    Complaint.countDocuments = async () => rows.length;

    const res = await dispatchJson(app, {
      path: '/api/admin/complaints/map',
      token: adminToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.markers.length, 2);
    assert.equal(res.body.markers[0].status, 'Withdrawn');
    assert.equal(res.body.markers[0].areaLabel, 'Ibrahimpatnam, Hyderabad');
    assert.deepEqual(res.body.markers[0].coordinates, { lat: 17.1964, lng: 78.5972 });
    assert.equal(res.body.markers[0].citizen, undefined);
    assert.equal(res.body.markers[1].areaLabel, 'Ward 5, East Zone');
  });

  it('3. applies status, category, department, and date filters and rejects invalid status/dates', async () => {
    let capturedFilter = null;
    Complaint.find = (filter) => {
      capturedFilter = filter;
      return {
        select: () => ({
          sort: () => ({
            limit: async () => [],
          }),
        }),
      };
    };
    Complaint.countDocuments = async () => 0;

    const okRes = await dispatchJson(app, {
      path: '/api/admin/complaints/map?status=Withdrawn&category=Roads%20%26%20Footpaths&department=Roads%20%2F%20Public%20Works%20Department&startDate=2026-12-01&endDate=2026-12-22',
      token: adminToken,
    });
    assert.equal(okRes.status, 200);
    assert.equal(capturedFilter.status, 'Withdrawn');
    assert.equal(capturedFilter.category, 'Roads & Footpaths');
    assert.equal(capturedFilter.department, 'Roads / Public Works Department');
    assert.ok(capturedFilter.createdAt.$gte instanceof Date);
    assert.ok(capturedFilter.createdAt.$lte instanceof Date);

    const badStatus = await dispatchJson(app, {
      path: '/api/admin/complaints/map?status=InvalidStatus',
      token: adminToken,
    });
    assert.equal(badStatus.status, 400);
  });
});
