const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const User = require('../models/User');
const Complaint = require('../models/Complaint');
const { registerUser } = require('../controllers/authController');
const {
  createComplaint,
  getComplaintById,
  verifyComplaint,
  assignComplaint,
  startComplaint,
  resolveComplaint,
} = require('../controllers/complaintController');
const { authorize } = require('../middleware/roleMiddleware');
const complaintRoutes = require('../routes/complaintRoutes');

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
  };
  return { req, res };
}

describe('Phase A: Three-Role Architecture & Officer-Managed Lifecycle', () => {
  const originalFindOne = Complaint.findOne;
  const originalFindById = Complaint.findById;

  afterEach(() => {
    Complaint.findOne = originalFindOne;
    Complaint.findById = originalFindById;
  });

  describe('User Model Role Enum', () => {
    it('accepts citizen, officer, and admin roles', () => {
      for (const role of ['citizen', 'officer', 'admin']) {
        const user = new User({
          name: 'Test User',
          email: `${role}@example.com`,
          password: 'Password123',
          role,
        });
        const err = user.validateSync();
        assert.equal(err, undefined, `Expected role "${role}" to be valid`);
      }
    });

    it('rejects removed field_staff role', () => {
      const user = new User({
        name: 'Legacy Staff',
        email: 'legacy@example.com',
        password: 'Password123',
        role: 'field_staff',
      });
      const err = user.validateSync();
      assert.ok(err, 'Expected validation error for field_staff role');
      assert.ok(err.errors.role, 'Expected role validation error');
    });
  });

  describe('Auth Controller Validation', () => {
    it('rejects non-string password during registration', async () => {
      const { req, res } = createMockReqRes({
        body: { name: 'Citizen One', email: 'c1@example.com', password: { bad: true } },
      });
      await registerUser(req, res);
      assert.equal(res.statusCode, 400);
    });

    it('rejects password shorter than 6 characters during registration', async () => {
      const { req, res } = createMockReqRes({
        body: { name: 'Citizen One', email: 'c1@example.com', password: '12345' },
      });
      await registerUser(req, res);
      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /at least 6 characters/i);
    });

    it('rejects public registration with privileged or legacy roles', async () => {
      for (const role of ['officer', 'admin', 'field_staff']) {
        const { req, res } = createMockReqRes({
          body: { name: 'User', email: 'u@example.com', password: 'Password123', role },
        });
        await registerUser(req, res);
        assert.equal(res.statusCode, 400);
      }
    });
  });

  describe('Complaint URL Validation & Route Table', () => {
    it('rejects non-http/https imageUrl in createComplaint', async () => {
      const citizenId = new mongoose.Types.ObjectId().toString();
      const { req, res } = createMockReqRes({
        user: { userId: citizenId, role: 'citizen' },
        body: {
          description: 'Deep pothole on 1st Street',
          location: { type: 'Point', coordinates: [77.5946, 12.9716] },
          imageUrl: 'javascript:alert(1)',
        },
      });
      await createComplaint(req, res);
      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /http:\/\/ or https:\/\//i);
    });

    it('removes field_staff routes from complaintRoutes', () => {
      const paths = complaintRoutes.stack
        .filter((layer) => layer.route)
        .map((layer) => ({
          path: layer.route.path,
          methods: Object.keys(layer.route.methods),
        }));

      assert.equal(
        paths.some((p) => p.path.includes('field-staff')),
        false,
        'No field-staff routes should remain'
      );
      assert.ok(paths.some((p) => p.path === '/:id/start' && p.methods.includes('post')));
      assert.ok(paths.some((p) => p.path === '/:id/resolve' && p.methods.includes('post')));
      assert.ok(paths.some((p) => p.path === '/:id' && p.methods.includes('get')));
    });
  });

  describe('Three-Role Authorization for GET /api/complaints/:id', () => {
    const citizen1Id = new mongoose.Types.ObjectId().toString();
    const citizen2Id = new mongoose.Types.ObjectId().toString();
    const officerId = new mongoose.Types.ObjectId().toString();
    const adminId = new mongoose.Types.ObjectId().toString();
    const complaint1Id = new mongoose.Types.ObjectId().toString();
    const complaint2Id = new mongoose.Types.ObjectId().toString();

    const mockComplaints = [
      { _id: complaint1Id, citizen: citizen1Id, description: 'Pothole', status: 'Reported' },
      { _id: complaint2Id, citizen: citizen2Id, description: 'Garbage', status: 'Verified' },
    ];

    function stubFindOne() {
      Complaint.findOne = (query) =>
        Promise.resolve(
          mockComplaints.find((c) => {
            if (query._id && c._id.toString() !== query._id.toString()) return false;
            if (query.citizen && c.citizen.toString() !== query.citizen.toString()) return false;
            return true;
          }) || null
        );
    }

    it('allows citizen to view own complaint and blocks other citizen complaints with 404', async () => {
      stubFindOne();
      const own = createMockReqRes({
        user: { userId: citizen1Id, role: 'citizen' },
        params: { id: complaint1Id },
      });
      await getComplaintById(own.req, own.res);
      assert.equal(own.res.statusCode, 200);
      assert.equal(own.res.body._id, complaint1Id);

      const other = createMockReqRes({
        user: { userId: citizen1Id, role: 'citizen' },
        params: { id: complaint2Id },
      });
      await getComplaintById(other.req, other.res);
      assert.equal(other.res.statusCode, 404);
    });

    it('allows officer and admin to view any complaint', async () => {
      stubFindOne();
      const officerRes = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaint2Id },
      });
      await getComplaintById(officerRes.req, officerRes.res);
      assert.equal(officerRes.res.statusCode, 200);
      assert.equal(officerRes.res.body._id, complaint2Id);

      const adminRes = createMockReqRes({
        user: { userId: adminId, role: 'admin' },
        params: { id: complaint1Id },
      });
      await getComplaintById(adminRes.req, adminRes.res);
      assert.equal(adminRes.res.statusCode, 200);
      assert.equal(adminRes.res.body._id, complaint1Id);
    });

    it('forbids legacy field_staff role in both authorize middleware and getComplaintById', async () => {
      const mw = authorize('citizen', 'officer', 'admin');
      const mwCall = createMockReqRes({ user: { userId: 'u1', role: 'field_staff' } });
      let nextCalled = false;
      mw(mwCall.req, mwCall.res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(mwCall.res.statusCode, 403);

      const ctrlCall = createMockReqRes({
        user: { userId: 'u1', role: 'field_staff' },
        params: { id: complaint1Id },
      });
      await getComplaintById(ctrlCall.req, ctrlCall.res);
      assert.equal(ctrlCall.res.statusCode, 403);
    });

    it('returns 400 for invalid ObjectId and 401 when user is missing', async () => {
      const badId = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: 'invalid-id' },
      });
      await getComplaintById(badId.req, badId.res);
      assert.equal(badId.res.statusCode, 400);

      const noUser = createMockReqRes({ user: null, params: { id: complaint1Id } });
      await getComplaintById(noUser.req, noUser.res);
      assert.equal(noUser.res.statusCode, 401);
    });
  });

  describe('Officer-Managed Complaint Lifecycle', () => {
    const officerId = new mongoose.Types.ObjectId().toString();
    const complaintId = new mongoose.Types.ObjectId().toString();

    function makeMockDoc(initialStatus) {
      const doc = {
        _id: complaintId,
        status: initialStatus,
        async save() {
          return this;
        },
      };
      return doc;
    }

    it('completes Reported -> Verified -> Assigned (field team) -> In Progress -> Resolved by officer', async () => {
      const doc = makeMockDoc('Reported');
      Complaint.findById = () => Promise.resolve(doc);

      // 1. Verify
      const vCall = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
      });
      await verifyComplaint(vCall.req, vCall.res);
      assert.equal(vCall.res.statusCode, 200);
      assert.equal(doc.status, 'Verified');
      assert.equal(doc.verifiedBy, officerId);
      assert.ok(doc.verifiedAt instanceof Date);

      // 2. Assign to municipal field team (no user lookup)
      const aCall = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
        body: { assignedTeamName: 'Road Maintenance Crew Alpha', assignedTeamId: 'TEAM-ROAD-01' },
      });
      await assignComplaint(aCall.req, aCall.res);
      assert.equal(aCall.res.statusCode, 200);
      assert.equal(doc.status, 'Assigned');
      assert.equal(doc.assignedTeamName, 'Road Maintenance Crew Alpha');
      assert.equal(doc.assignedTeamId, 'TEAM-ROAD-01');
      assert.equal(doc.assignedBy, officerId);
      assert.ok(doc.assignedAt instanceof Date);

      // 3. Start work (Officer)
      const sCall = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
      });
      await startComplaint(sCall.req, sCall.res);
      assert.equal(sCall.res.statusCode, 200);
      assert.equal(doc.status, 'In Progress');
      assert.equal(doc.startedBy, officerId);
      assert.ok(doc.startedAt instanceof Date);

      // 4. Confirm resolution (Officer)
      const rCall = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
        body: {
          resolutionNote: 'Pothole patched and inspected.',
          resolvedImageUrl: 'https://example.com/resolved.jpg',
        },
      });
      await resolveComplaint(rCall.req, rCall.res);
      assert.equal(rCall.res.statusCode, 200);
      assert.equal(doc.status, 'Resolved');
      assert.equal(doc.resolvedBy, officerId);
      assert.equal(doc.resolutionNote, 'Pothole patched and inspected.');
      assert.equal(doc.resolvedImageUrl, 'https://example.com/resolved.jpg');
      assert.ok(doc.resolvedAt instanceof Date);
    });

    it('rejects missing assignedTeamName, invalid resolvedImageUrl, and invalid status transitions', async () => {
      const doc = makeMockDoc('Verified');
      Complaint.findById = () => Promise.resolve(doc);

      const missingTeam = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
        body: { assignedTeamName: '   ' },
      });
      await assignComplaint(missingTeam.req, missingTeam.res);
      assert.equal(missingTeam.res.statusCode, 400);

      // Trying to start a Verified (not Assigned) complaint -> 409
      const badStart = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
      });
      await startComplaint(badStart.req, badStart.res);
      assert.equal(badStart.res.statusCode, 409);

      // Trying to resolve with invalid URL while In Progress -> 400
      doc.status = 'In Progress';
      const badUrl = createMockReqRes({
        user: { userId: officerId, role: 'officer' },
        params: { id: complaintId },
        body: { resolvedImageUrl: 'ftp://bad.example.com/pic.jpg' },
      });
      await resolveComplaint(badUrl.req, badUrl.res);
      assert.equal(badUrl.res.statusCode, 400);
    });
  });
});
