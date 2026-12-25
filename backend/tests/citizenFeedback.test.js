const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const complaintRoutes = require('../routes/complaintRoutes');

async function dispatchJson(app, { method = 'POST', path, token, body } = {}) {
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

describe('Citizen Feedback & Rating Module (POST /api/complaints/:id/feedback)', () => {
  let app;
  const origFindById = Complaint.findById;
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
    Complaint.findById = origFindById;
  });

  it('1. accepts valid feedback (1-5 rating + optional comment) from owner on Resolved complaint', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = new Complaint({
      _id: complaintId,
      citizen: ownerId,
      description: 'Pothole fixed',
      status: 'Resolved',
      location: { type: 'Point', coordinates: [78.59, 17.19] },
    });
    doc.save = async function () {
      return this;
    };
    Complaint.findById = async () => doc;

    const res = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/feedback`,
      token: ownerToken,
      body: { rating: 5, comment: 'Quick and clean road repair.' },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.feedback.rating, 5);
    assert.equal(res.body.feedback.comment, 'Quick and clean road repair.');
    assert.equal(String(res.body.feedback.submittedBy), ownerId);
    assert.ok(res.body.feedback.submittedAt);
  });

  it('2. rejects unauthenticated (401) and non-citizen (403) feedback requests', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const unauth = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/feedback`,
      body: { rating: 4 },
    });
    assert.equal(unauth.status, 401);

    const officerRes = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/feedback`,
      token: officerToken,
      body: { rating: 4 },
    });
    assert.equal(officerRes.status, 403);
  });

  it('3. rejects feedback submitted by another citizen with 403', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = new Complaint({
      _id: complaintId,
      citizen: ownerId,
      description: 'Streetlight repaired',
      status: 'Resolved',
      location: { type: 'Point', coordinates: [78.59, 17.19] },
    });
    Complaint.findById = async () => doc;

    const res = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/feedback`,
      token: otherToken,
      body: { rating: 3 },
    });
    assert.equal(res.status, 403);
  });

  it('4. rejects feedback for unresolved complaints (Reported, Verified, Assigned, In Progress, Withdrawn) with 409', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    for (const status of ['Reported', 'Verified', 'Assigned', 'In Progress', 'Withdrawn']) {
      const doc = new Complaint({
        _id: complaintId,
        citizen: ownerId,
        description: 'Open issue',
        status,
        location: { type: 'Point', coordinates: [78.59, 17.19] },
      });
      Complaint.findById = async () => doc;

      const res = await dispatchJson(app, {
        path: `/api/complaints/${complaintId}/feedback`,
        token: ownerToken,
        body: { rating: 4 },
      });
      assert.equal(res.status, 409, `Expected 409 for status ${status}`);
    }
  });

  it('5. rejects duplicate feedback submission on the same resolved complaint with 409', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = new Complaint({
      _id: complaintId,
      citizen: ownerId,
      description: 'Resolved drain issue',
      status: 'Resolved',
      feedback: {
        rating: 4,
        comment: 'Good job',
        submittedBy: ownerId,
        submittedAt: new Date(),
      },
      location: { type: 'Point', coordinates: [78.59, 17.19] },
    });
    Complaint.findById = async () => doc;

    const res = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/feedback`,
      token: ownerToken,
      body: { rating: 5 },
    });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /already been submitted/i);
  });

  it('6. validates rating boundaries (1-5 integer) and comment length (<=500 chars)', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    for (const badRating of [0, 6, 3.5, 'bad', null, true]) {
      const res = await dispatchJson(app, {
        path: `/api/complaints/${complaintId}/feedback`,
        token: ownerToken,
        body: { rating: badRating },
      });
      assert.equal(res.status, 400, `Expected 400 for rating ${String(badRating)}`);
    }

    const longCommentRes = await dispatchJson(app, {
      path: `/api/complaints/${complaintId}/feedback`,
      token: ownerToken,
      body: { rating: 5, comment: 'a'.repeat(501) },
    });
    assert.equal(longCommentRes.status, 400);
  });
});
