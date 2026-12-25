const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const routingService = require('../services/routingService');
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

describe('Community Feed Location & Complaint Withdrawal', () => {
  let app;
  const origFind = Complaint.find;
  const origFindById = Complaint.findById;
  const origCountDocuments = Complaint.countDocuments;
  const ownerId = new mongoose.Types.ObjectId().toString();
  const otherCitizenId = new mongoose.Types.ObjectId().toString();
  const officerId = new mongoose.Types.ObjectId().toString();
  let ownerToken;
  let otherToken;
  let officerToken;

  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-tests';
    ownerToken = jwt.sign({ userId: ownerId, role: 'citizen' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });
    otherToken = jwt.sign({ userId: otherCitizenId, role: 'citizen' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });
    officerToken = jwt.sign({ userId: officerId, role: 'officer' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    Complaint.find = origFind;
    Complaint.findById = origFindById;
    Complaint.countDocuments = origCountDocuments;
  });

  it('1. formats community feed locationLabel from areaName or ward/zone without exposing coordinates', async () => {
    const rows = [
      {
        _id: new mongoose.Types.ObjectId(),
        category: 'Roads & Footpaths',
        description: 'Pothole near market',
        status: 'Reported',
        areaName: 'Ibrahimpatnam, Hyderabad',
        ward: 'Unassigned',
        zone: 'Unassigned',
        location: { type: 'Point', coordinates: [78.6, 17.2] },
        supporters: [],
        createdAt: new Date(),
      },
      {
        _id: new mongoose.Types.ObjectId(),
        category: 'Street Lighting',
        description: 'Dark street corner',
        status: 'Verified',
        ward: 'Ward 12',
        zone: 'South Zone',
        supporters: [],
        createdAt: new Date(),
      },
    ];

    Complaint.find = () => ({
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: async () => rows,
          }),
        }),
      }),
    });
    Complaint.countDocuments = async () => rows.length;

    const res = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/community',
      token: ownerToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.complaints.length, 2);
    assert.equal(res.body.complaints[0].locationLabel, 'Ibrahimpatnam, Hyderabad');
    assert.equal(res.body.complaints[0].location, undefined);
    assert.equal(res.body.complaints[1].locationLabel, 'Ward 12, South Zone');
  });

  it('2. falls back to "Location unavailable" when areaName, ward, and zone are missing or Unassigned', async () => {
    const rows = [
      {
        _id: new mongoose.Types.ObjectId(),
        category: 'Garbage & Solid Waste',
        description: 'Overflowing bin',
        status: 'Reported',
        ward: 'Unassigned',
        zone: 'Unassigned',
        supporters: [],
        createdAt: new Date(),
      },
    ];

    Complaint.find = () => ({
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: async () => rows,
          }),
        }),
      }),
    });
    Complaint.countDocuments = async () => 1;

    const res = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/community',
      token: ownerToken,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.complaints[0].locationLabel, 'Location unavailable');

    // Also verify resolveAreaName extracts only coarse area/city and omits street/house_number
    const area = await routingService.resolveAreaName(17.1964, 78.5972, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          address: {
            house_number: '12-34',
            road: 'Private Lane',
            suburb: 'Vastunagar',
            city: 'Ibrahimpatnam',
          },
        }),
      }),
    });
    assert.equal(area, 'Vastunagar, Ibrahimpatnam');
  });

  it('3. allows complaint owner to withdraw Reported or Verified complaint and records audit fields', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = new Complaint({
      _id: complaintId,
      citizen: ownerId,
      description: 'Broken streetlight',
      category: 'Street Lighting',
      status: 'Verified',
      location: { type: 'Point', coordinates: [78.5, 17.3] },
    });
    doc.save = async function () {
      return this;
    };

    Complaint.findById = async () => doc;

    const res = await dispatchJson(app, {
      method: 'POST',
      path: `/api/complaints/${complaintId}/withdraw`,
      token: ownerToken,
      body: { reason: 'Issue already fixed by local crew' },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'Withdrawn');
    assert.equal(String(res.body.withdrawnBy), ownerId);
    assert.ok(res.body.withdrawnAt);
    assert.equal(res.body.withdrawalReason, 'Issue already fixed by local crew');
  });

  it('4. rejects withdrawal attempt by another citizen with 403', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = new Complaint({
      _id: complaintId,
      citizen: ownerId,
      description: 'Pothole',
      category: 'Roads & Footpaths',
      status: 'Reported',
      location: { type: 'Point', coordinates: [78.5, 17.3] },
    });

    Complaint.findById = async () => doc;

    const res = await dispatchJson(app, {
      method: 'POST',
      path: `/api/complaints/${complaintId}/withdraw`,
      token: otherToken,
      body: { reason: 'Not mine' },
    });

    assert.equal(res.status, 403);
    assert.equal(doc.status, 'Reported');
  });

  it('5. rejects withdrawal for Assigned, In Progress, Resolved, and already Withdrawn complaints with 409', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    for (const status of ['Assigned', 'In Progress', 'Resolved', 'Withdrawn']) {
      const doc = new Complaint({
        _id: complaintId,
        citizen: ownerId,
        description: 'Drainage issue',
        category: 'Drainage & Water Supply',
        status,
        location: { type: 'Point', coordinates: [78.5, 17.3] },
      });
      Complaint.findById = async () => doc;

      const res = await dispatchJson(app, {
        method: 'POST',
        path: `/api/complaints/${complaintId}/withdraw`,
        token: ownerToken,
      });

      assert.equal(res.status, 409, `Expected 409 for status ${status}`);
    }
  });

  it('6. excludes Withdrawn complaints from active officer queue', async () => {
    let capturedQuery = null;
    Complaint.find = (query) => {
      capturedQuery = query;
      return {
        sort: async () => [
          {
            _id: new mongoose.Types.ObjectId(),
            status: 'Reported',
            description: 'Active pothole',
          },
        ],
      };
    };

    const res = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints/officer/queue',
      token: officerToken,
    });

    assert.equal(res.status, 200);
    assert.deepEqual(capturedQuery.status, { $ne: 'Withdrawn' });
    assert.equal(res.body.length, 1);
  });

  it('7. preserves Withdrawn complaints in citizen history and blocks supporting Withdrawn complaints', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const withdrawnDoc = new Complaint({
      _id: complaintId,
      citizen: ownerId,
      description: 'Withdrawn report',
      category: 'Other',
      status: 'Withdrawn',
      withdrawnAt: new Date(),
      withdrawalReason: 'Duplicate',
      location: { type: 'Point', coordinates: [78.5, 17.3] },
    });

    Complaint.find = () => ({
      sort: async () => [withdrawnDoc],
    });

    const historyRes = await dispatchJson(app, {
      method: 'GET',
      path: '/api/complaints',
      token: ownerToken,
    });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.body.length, 1);
    assert.equal(historyRes.body[0].status, 'Withdrawn');
    assert.equal(historyRes.body[0].withdrawalReason, 'Duplicate');

    Complaint.findById = async () => withdrawnDoc;
    const supportRes = await dispatchJson(app, {
      method: 'POST',
      path: `/api/complaints/${complaintId}/support`,
      token: otherToken,
    });
    assert.equal(supportRes.status, 409);
  });
});
