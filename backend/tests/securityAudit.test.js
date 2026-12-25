const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const User = require('../models/User');
const { protect } = require('../middleware/authMiddleware');
const { loginUser } = require('../controllers/authController');
const authRoutes = require('../routes/authRoutes');

function createMockReqRes({ headers = {}, body = {} } = {}) {
  const req = { headers, body };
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

describe('Final Security and Consistency Audit', () => {
  const originalReadyStateDescriptor = Object.getOwnPropertyDescriptor(
    mongoose.connection,
    'readyState'
  );
  const originalUserFindById = User.findById;
  const originalUserFindOne = User.findOne;
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    if (originalReadyStateDescriptor) {
      Object.defineProperty(mongoose.connection, 'readyState', originalReadyStateDescriptor);
    }
    User.findById = originalUserFindById;
    User.findOne = originalUserFindOne;
    process.env.JWT_SECRET = originalJwtSecret;
  });

  it('rejects deactivated accounts with 403 in protect middleware when DB is connected', async () => {
    process.env.JWT_SECRET = 'test-secret-key';
    const userId = new mongoose.Types.ObjectId().toString();
    const token = jwt.sign({ userId, role: 'officer' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    Object.defineProperty(mongoose.connection, 'readyState', {
      configurable: true,
      get: () => 1,
    });
    User.findById = () => ({
      select: () => Promise.resolve({ _id: userId, role: 'officer', isActive: false }),
    });

    const { req, res } = createMockReqRes({
      headers: { authorization: `Bearer ${token}` },
    });
    let nextCalled = false;
    await protect(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.match(res.body.message, /deactivated/i);
  });

  it('rejects non-string NoSQL operator payloads in loginUser before querying DB', async () => {
    let dbCalled = false;
    User.findOne = () => {
      dbCalled = true;
      return Promise.resolve(null);
    };

    const { req, res } = createMockReqRes({
      body: { email: { $ne: '' }, password: 'Password123' },
    });
    await loginUser(req, res);

    assert.equal(dbCalled, false);
    assert.equal(res.statusCode, 400);
  });

  it('applies rate-limiting middleware to /login as well as OTP routes', () => {
    const loginLayer = authRoutes.stack.find(
      (layer) => layer.route && layer.route.path === '/login'
    );
    assert.ok(loginLayer, 'Expected /login route in authRoutes');
    // Route stack should contain both rate limiter and loginUser handler
    assert.equal(loginLayer.route.stack.length, 2);
  });
});
