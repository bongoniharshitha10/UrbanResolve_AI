const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const User = require('../models/User');
const Complaint = require('../models/Complaint');
const {
  getComplaintById,
  getOfficerComplaints,
  verifyComplaint,
  assignComplaint,
  startComplaint,
  resolveComplaint,
  checkComplaintStreetView,
  getComplaintStreetViewImage,
} = require('../controllers/complaintController');
const { reassignAdminComplaint } = require('../controllers/adminController');

function createMockReqRes({ user, params = {}, body = {}, headers = {} } = {}) {
  const req = { user, params, body, headers };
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
    send(data) {
      this.body = data;
      return this;
    },
    setHeader() {},
  };
  return { req, res };
}

describe('Field-Team Assignment and Officer Queue Consistency', () => {
  const originalFind = Complaint.find;
  const originalFindOne = Complaint.findOne;
  const originalFindById = Complaint.findById;
  const originalUserFindById = User.findById;

  afterEach(() => {
    Complaint.find = originalFind;
    Complaint.findOne = originalFindOne;
    Complaint.findById = originalFindById;
    User.findById = originalUserFindById;
  });

  const officerAId = new mongoose.Types.ObjectId().toString();
  const officerBId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();

  function matchesOfficerQueueFilter(complaint, query) {
    if (query.status && query.status.$ne && complaint.status === query.status.$ne) {
      return false;
    }
    if (Array.isArray(query.$or)) {
      return query.$or.some((clause) => {
        if (clause.assignedTo === null) {
          return complaint.assignedTo === null || complaint.assignedTo === undefined;
        }
        if (clause.assignedTo && clause.assignedTo.$exists === false) {
          return complaint.assignedTo === undefined;
        }
        if (clause.assignedTo) {
          return String(complaint.assignedTo) === String(clause.assignedTo);
        }
        return false;
      });
    }
    return true;
  }

  it('filters officer queue to unassigned and own-assigned non-Withdrawn complaints', async () => {
    const cUnassigned = { _id: new mongoose.Types.ObjectId().toString(), status: 'Reported', assignedTo: null };
    const cOfficerA = { _id: new mongoose.Types.ObjectId().toString(), status: 'Verified', assignedTo: officerAId };
    const cOfficerB = { _id: new mongoose.Types.ObjectId().toString(), status: 'Assigned', assignedTo: officerBId };
    const cWithdrawn = { _id: new mongoose.Types.ObjectId().toString(), status: 'Withdrawn', assignedTo: officerAId };
    const dataset = [cUnassigned, cOfficerA, cOfficerB, cWithdrawn];

    Complaint.find = (query) => ({
      sort: () => Promise.resolve(dataset.filter((c) => matchesOfficerQueueFilter(c, query))),
    });

    const callA = createMockReqRes({ user: { userId: officerAId, role: 'officer' } });
    await getOfficerComplaints(callA.req, callA.res);
    assert.equal(callA.res.statusCode, 200);
    assert.deepEqual(
      callA.res.body.map((c) => c._id),
      [cUnassigned._id, cOfficerA._id]
    );

    const callB = createMockReqRes({ user: { userId: officerBId, role: 'officer' } });
    await getOfficerComplaints(callB.req, callB.res);
    assert.equal(callB.res.statusCode, 200);
    assert.deepEqual(
      callB.res.body.map((c) => c._id),
      [cUnassigned._id, cOfficerB._id]
    );
  });

  it('restricts getComplaintById for officers on complaints assigned to another officer while allowing admin', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = { _id: complaintId, status: 'Assigned', assignedTo: officerAId };

    Complaint.findOne = (query) =>
      Promise.resolve(String(query._id) === complaintId ? doc : null);

    // Officer A can view own assigned complaint
    const ownCall = createMockReqRes({
      user: { userId: officerAId, role: 'officer' },
      params: { id: complaintId },
    });
    await getComplaintById(ownCall.req, ownCall.res);
    assert.equal(ownCall.res.statusCode, 200);

    // Officer B is blocked with 403
    const otherCall = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
    });
    await getComplaintById(otherCall.req, otherCall.res);
    assert.equal(otherCall.res.statusCode, 403);

    // Admin can view any complaint
    const adminCall = createMockReqRes({
      user: { userId: adminId, role: 'admin' },
      params: { id: complaintId },
    });
    await getComplaintById(adminCall.req, adminCall.res);
    assert.equal(adminCall.res.statusCode, 200);
    assert.equal(adminCall.res.body._id, complaintId);
  });

  it('blocks another officer from modifying or checking Street View on an assigned complaint', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = {
      _id: complaintId,
      status: 'Reported',
      assignedTo: officerAId,
      location: { type: 'Point', coordinates: [78.5, 17.3] },
      async save() {
        return this;
      },
    };
    Complaint.findById = () => Promise.resolve(doc);

    const verifyOther = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
    });
    await verifyComplaint(verifyOther.req, verifyOther.res);
    assert.equal(verifyOther.res.statusCode, 403);
    assert.equal(doc.status, 'Reported');

    doc.status = 'Verified';
    const assignOther = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
      body: { assignedTeamName: 'Sanitation Unit', assignedTeamId: 'TEAM-SAN-01' },
    });
    await assignComplaint(assignOther.req, assignOther.res);
    assert.equal(assignOther.res.statusCode, 403);
    assert.equal(doc.status, 'Verified');

    doc.status = 'Assigned';
    const startOther = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
    });
    await startComplaint(startOther.req, startOther.res);
    assert.equal(startOther.res.statusCode, 403);
    assert.equal(doc.status, 'Assigned');

    doc.status = 'In Progress';
    const resolveOther = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
      body: { resolutionNote: 'Done' },
    });
    await resolveComplaint(resolveOther.req, resolveOther.res);
    assert.equal(resolveOther.res.statusCode, 403);
    assert.equal(doc.status, 'In Progress');

    const svMetaOther = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
    });
    await checkComplaintStreetView(svMetaOther.req, svMetaOther.res);
    assert.equal(svMetaOther.res.statusCode, 403);

    const svImgOther = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
    });
    await getComplaintStreetViewImage(svImgOther.req, svImgOther.res);
    assert.equal(svImgOther.res.statusCode, 403);
  });

  it('preserves lifecycle and team metadata for assigned officer and moves queue on admin reassignment', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = {
      _id: complaintId,
      status: 'Reported',
      department: 'Roads & Public Works',
      assignedTo: officerAId,
      async save() {
        return this;
      },
    };
    Complaint.findById = () => Promise.resolve(doc);
    Complaint.find = (query) => ({
      sort: () => Promise.resolve([doc].filter((c) => matchesOfficerQueueFilter(c, query))),
    });

    // Assigned officer completes Verify -> Assign -> Start -> Resolve
    const vCall = createMockReqRes({ user: { userId: officerAId, role: 'officer' }, params: { id: complaintId } });
    await verifyComplaint(vCall.req, vCall.res);
    assert.equal(vCall.res.statusCode, 200);
    assert.equal(doc.status, 'Verified');

    const aCall = createMockReqRes({
      user: { userId: officerAId, role: 'officer' },
      params: { id: complaintId },
      body: { assignedTeamName: 'Road Maintenance Crew Alpha', assignedTeamId: 'TEAM-ROAD-01' },
    });
    await assignComplaint(aCall.req, aCall.res);
    assert.equal(aCall.res.statusCode, 200);
    assert.equal(doc.status, 'Assigned');
    assert.equal(doc.assignedTo, officerAId);
    assert.equal(doc.assignedTeamName, 'Road Maintenance Crew Alpha');
    assert.equal(doc.assignedTeamId, 'TEAM-ROAD-01');
    assert.equal(doc.department, 'Roads & Public Works');
    assert.equal(doc.assignedBy, officerAId);
    assert.ok(doc.assignedAt instanceof Date);

    // Admin reassigns to Officer B
    User.findById = (id) =>
      Promise.resolve(
        String(id) === officerBId
          ? { _id: officerBId, name: 'Officer B', email: 'b@urbanresolve.gov', role: 'officer', isActive: true }
          : null
      );

    const reassignCall = createMockReqRes({
      user: { userId: adminId, role: 'admin' },
      params: { id: complaintId },
      body: {
        officerId: officerBId,
        assignedTeamName: 'Road Maintenance Crew Beta',
        assignedTeamId: 'TEAM-ROAD-02',
      },
    });
    await reassignAdminComplaint(reassignCall.req, reassignCall.res);
    assert.equal(reassignCall.res.statusCode, 200);
    assert.equal(doc.assignedTo, officerBId);
    assert.equal(doc.assignedTeamName, 'Road Maintenance Crew Beta');
    assert.equal(doc.assignedTeamId, 'TEAM-ROAD-02');
    assert.equal(doc.status, 'Assigned');

    // Officer A no longer sees it; Officer B sees it
    const qA = createMockReqRes({ user: { userId: officerAId, role: 'officer' } });
    await getOfficerComplaints(qA.req, qA.res);
    assert.equal(qA.res.body.length, 0);

    const qB = createMockReqRes({ user: { userId: officerBId, role: 'officer' } });
    await getOfficerComplaints(qB.req, qB.res);
    assert.equal(qB.res.body.length, 1);
    assert.equal(qB.res.body[0]._id, complaintId);

    // Officer B can Start -> Resolve
    const sCall = createMockReqRes({ user: { userId: officerBId, role: 'officer' }, params: { id: complaintId } });
    await startComplaint(sCall.req, sCall.res);
    assert.equal(sCall.res.statusCode, 200);
    assert.equal(doc.status, 'In Progress');

    const rCall = createMockReqRes({
      user: { userId: officerBId, role: 'officer' },
      params: { id: complaintId },
      body: { resolutionNote: 'Pothole patched' },
    });
    await resolveComplaint(rCall.req, rCall.res);
    assert.equal(rCall.res.statusCode, 200);
    assert.equal(doc.status, 'Resolved');
  });

  it('rejects invalid assignment inputs without mutating complaint state', async () => {
    const complaintId = new mongoose.Types.ObjectId().toString();
    const doc = {
      _id: complaintId,
      status: 'Verified',
      assignedTo: officerAId,
      async save() {
        return this;
      },
    };
    Complaint.findById = () => Promise.resolve(doc);

    const badTeamCall = createMockReqRes({
      user: { userId: officerAId, role: 'officer' },
      params: { id: complaintId },
      body: { assignedTeamName: '   ' },
    });
    await assignComplaint(badTeamCall.req, badTeamCall.res);
    assert.equal(badTeamCall.res.statusCode, 400);
    assert.equal(doc.status, 'Verified');
  });
});
