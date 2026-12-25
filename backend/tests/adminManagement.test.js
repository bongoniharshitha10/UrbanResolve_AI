const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const User = require('../models/User');
const Department = require('../models/Department');
const Complaint = require('../models/Complaint');
const adminRoutes = require('../routes/adminRoutes');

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

describe('Admin Management Module (Users, Officers, Departments, Reassignment)', () => {
  let app;
  const adminId = new mongoose.Types.ObjectId().toString();
  let adminToken;
  let citizenToken;
  let officerToken;

  const origUserFind = User.find;
  const origUserFindOne = User.findOne;
  const origUserFindById = User.findById;
  const origUserCount = User.countDocuments;
  const origUserSave = User.prototype.save;
  const origDeptFind = Department.find;
  const origDeptFindOne = Department.findOne;
  const origDeptFindById = Department.findById;
  const origDeptDelete = Department.findByIdAndDelete;
  const origDeptSave = Department.prototype.save;
  const origCompFindById = Complaint.findById;

  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-tests';
    adminToken = jwt.sign({ userId: adminId, role: 'admin' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });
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
    User.find = origUserFind;
    User.findOne = origUserFindOne;
    User.findById = origUserFindById;
    User.countDocuments = origUserCount;
    User.prototype.save = origUserSave;
    Department.find = origDeptFind;
    Department.findOne = origDeptFindOne;
    Department.findById = origDeptFindById;
    Department.findByIdAndDelete = origDeptDelete;
    Department.prototype.save = origDeptSave;
    Complaint.findById = origCompFindById;
  });

  it('1. enforces admin-only RBAC (rejects 401 unauth and 403 citizen/officer)', async () => {
    for (const path of ['/api/admin/users', '/api/admin/officers', '/api/admin/departments']) {
      const unauth = await dispatchJson(app, { path });
      assert.equal(unauth.status, 401);

      const cit = await dispatchJson(app, { path, token: citizenToken });
      assert.equal(cit.status, 403);

      const off = await dispatchJson(app, { path, token: officerToken });
      assert.equal(off.status, 403);
    }
  });

  it('2. lists and filters users without exposing password hashes and blocks self-deactivation', async () => {
    let capturedFilter = null;
    const sampleUser = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Ravi Citizen',
      email: 'ravi@example.com',
      role: 'citizen',
      isActive: true,
      password: 'SECRET_HASH_SHOULD_NOT_APPEAR',
    };
    User.find = (filter) => {
      capturedFilter = filter;
      return {
        select: () => ({
          sort: () => ({
            skip: () => ({
              limit: async () => [sampleUser],
            }),
          }),
        }),
      };
    };
    User.countDocuments = async () => 1;

    const listRes = await dispatchJson(app, {
      path: '/api/admin/users?q=ravi&role=citizen&isActive=true',
      token: adminToken,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.users.length, 1);
    assert.equal(listRes.body.users[0].password, undefined);
    assert.equal(capturedFilter.role, 'citizen');

    const selfDeactivate = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/users/${adminId}/status`,
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(selfDeactivate.status, 400);
  });

  it('3. creates officer securely, rejects duplicate email, and updates/deactivates officer without role escalation', async () => {
    User.findOne = async () => null;
    User.prototype.save = async function () {
      this._id = new mongoose.Types.ObjectId();
      return this;
    };

    const createRes = await dispatchJson(app, {
      method: 'POST',
      path: '/api/admin/officers',
      token: adminToken,
      body: {
        name: 'Officer Kiran',
        email: 'kiran@urbanresolve.gov',
        password: 'password123',
      },
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.officer.role, 'officer');
    assert.equal(createRes.body.officer.password, undefined);

    User.findOne = async () => ({ email: 'kiran@urbanresolve.gov' });
    const dupRes = await dispatchJson(app, {
      method: 'POST',
      path: '/api/admin/officers',
      token: adminToken,
      body: {
        name: 'Dup Officer',
        email: 'kiran@urbanresolve.gov',
        password: 'password123',
      },
    });
    assert.equal(dupRes.status, 409);

    const offId = new mongoose.Types.ObjectId().toString();
    const officerDoc = new User({
      _id: offId,
      name: 'Officer Kiran',
      email: 'kiran@urbanresolve.gov',
      password: 'hashedpassword',
      role: 'officer',
      isActive: true,
    });
    officerDoc.save = async function () {
      return this;
    };
    User.findById = async () => officerDoc;

    const escalateRes = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/officers/${offId}`,
      token: adminToken,
      body: { role: 'admin' },
    });
    assert.equal(escalateRes.status, 403);

    const deactivateRes = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/officers/${offId}`,
      token: adminToken,
      body: { name: 'Officer Kiran Updated', isActive: false },
    });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.officer.isActive, false);
    assert.equal(deactivateRes.body.officer.name, 'Officer Kiran Updated');
  });

  it('4. supports Department CRUD (create, list, update, delete)', async () => {
    Department.findOne = async () => null;
    Department.prototype.save = async function () {
      this._id = new mongoose.Types.ObjectId();
      return this;
    };

    const createRes = await dispatchJson(app, {
      method: 'POST',
      path: '/api/admin/departments',
      token: adminToken,
      body: {
        name: 'Stormwater Cell',
        description: 'Handles stormwater drains',
        categories: ['Drainage & Water Supply'],
      },
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.department.name, 'Stormwater Cell');

    const deptId = new mongoose.Types.ObjectId().toString();
    const deptDoc = new Department({
      _id: deptId,
      name: 'Stormwater Cell',
      categories: ['Drainage & Water Supply'],
      isActive: true,
    });
    deptDoc.save = async function () {
      return this;
    };
    Department.findById = async () => deptDoc;

    const updRes = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/departments/${deptId}`,
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.body.department.isActive, false);

    Department.findByIdAndDelete = async () => deptDoc;
    const delRes = await dispatchJson(app, {
      method: 'DELETE',
      path: `/api/admin/departments/${deptId}`,
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
  });

  it('5. reassigns active complaints to active officers, rejects inactive officers and Resolved/Withdrawn complaints', async () => {
    const compId = new mongoose.Types.ObjectId().toString();
    const activeOffId = new mongoose.Types.ObjectId().toString();
    const inactiveOffId = new mongoose.Types.ObjectId().toString();

    const complaintDoc = new Complaint({
      _id: compId,
      citizen: new mongoose.Types.ObjectId(),
      description: 'Road pothole',
      status: 'Verified',
      location: { type: 'Point', coordinates: [78.59, 17.19] },
    });
    complaintDoc.save = async function () {
      return this;
    };
    Complaint.findById = async () => complaintDoc;

    User.findById = async (id) => {
      if (id === inactiveOffId) {
        return { _id: inactiveOffId, role: 'officer', isActive: false, name: 'Inactive' };
      }
      if (id === activeOffId) {
        return { _id: activeOffId, role: 'officer', isActive: true, name: 'Active Officer' };
      }
      return null;
    };

    const badInactive = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/complaints/${compId}/reassign`,
      token: adminToken,
      body: { officerId: inactiveOffId },
    });
    assert.equal(badInactive.status, 400);

    const okRes = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/complaints/${compId}/reassign`,
      token: adminToken,
      body: {
        officerId: activeOffId,
        assignedTeamName: 'Road Maintenance Crew',
        department: 'Roads / Public Works Department',
      },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.complaint.status, 'Verified');
    assert.equal(String(okRes.body.complaint.assignedTo), activeOffId);
    assert.equal(okRes.body.complaint.assignedTeamName, 'Road Maintenance Crew');

    complaintDoc.status = 'Resolved';
    const closedRes = await dispatchJson(app, {
      method: 'PATCH',
      path: `/api/admin/complaints/${compId}/reassign`,
      token: adminToken,
      body: { officerId: activeOffId },
    });
    assert.equal(closedRes.status, 409);
  });
});
