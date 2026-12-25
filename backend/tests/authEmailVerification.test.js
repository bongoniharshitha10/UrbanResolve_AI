const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const mongoose = require('mongoose');

const User = require('../models/User');
const emailService = require('../services/emailService');
const authRoutes = require('../routes/authRoutes');

async function dispatchJson(app, { method = 'POST', path, body } = {}) {
  const req = new PassThrough();
  req.method = method;
  req.url = path;
  req.originalUrl = path;
  req.headers = {};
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

describe('Auth Email Verification & Role Compatibility', () => {
  let app;
  const origFindOne = User.findOne;
  const origSave = User.prototype.save;
  const origDeleteOne = User.deleteOne;
  const origSendMail = emailService.sendVerificationOtpEmail;

  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-tests';
    app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
  });

  afterEach(() => {
    User.findOne = origFindOne;
    User.prototype.save = origSave;
    User.deleteOne = origDeleteOne;
    emailService.sendVerificationOtpEmail = origSendMail;
  });

  it('1, 2, 3, 6 & 11. registers citizen, sends OTP without exposing it, verifies once, blocks reuse, and allows verified login', async () => {
    const store = new Map();
    let capturedOtp = null;

    User.findOne = async ({ email }) => store.get(email) || null;
    User.prototype.save = async function () {
      if (!this._id) this._id = new mongoose.Types.ObjectId();
      if (this.isModified('password') && !String(this.password).startsWith('$2')) {
        const bcrypt = require('bcryptjs');
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
      }
      store.set(this.email, this);
      return this;
    };
    emailService.sendVerificationOtpEmail = async ({ to, otp }) => {
      capturedOtp = otp;
      assert.match(otp, /^\d{6}$/);
      assert.equal(to, 'citizen.verify@example.com');
    };

    const regRes = await dispatchJson(app, {
      path: '/api/auth/register',
      body: {
        name: 'Test Citizen',
        email: 'citizen.verify@example.com',
        password: 'password123',
        role: 'citizen',
      },
    });

    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.requiresVerification, true);
    assert.equal(regRes.body.otp, undefined);
    assert.equal(regRes.body.token, undefined);
    assert.ok(capturedOtp);

    const saved = store.get('citizen.verify@example.com');
    assert.equal(saved.isEmailVerified, false);
    assert.notEqual(saved.emailVerificationOtpHash, capturedOtp);

    // 10. Unverified citizen cannot log in
    const unverifiedLogin = await dispatchJson(app, {
      path: '/api/auth/login',
      body: { email: 'citizen.verify@example.com', password: 'password123' },
    });
    assert.equal(unverifiedLogin.status, 403);
    assert.equal(unverifiedLogin.body.requiresVerification, true);

    // 3. Correct OTP verifies email without auto-login
    const verifyRes = await dispatchJson(app, {
      path: '/api/auth/verify-email',
      body: { email: 'citizen.verify@example.com', otp: capturedOtp },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.verified, true);
    assert.equal(verifyRes.body.token, undefined);

    // 6. Reused OTP is rejected
    const reuseRes = await dispatchJson(app, {
      path: '/api/auth/verify-email',
      body: { email: 'citizen.verify@example.com', otp: capturedOtp },
    });
    assert.equal(reuseRes.status, 400);

    // 11. Verified citizen can log in
    const verifiedLogin = await dispatchJson(app, {
      path: '/api/auth/login',
      body: { email: 'citizen.verify@example.com', password: 'password123' },
    });
    assert.equal(verifiedLogin.status, 200);
    assert.ok(verifiedLogin.body.token);
    assert.equal(verifiedLogin.body.user.role, 'citizen');
  });

  it('4 & 5. rejects incorrect and expired OTPs', async () => {
    const crypto = require('crypto');
    const otpHash = crypto.createHash('sha256').update('123456').digest('hex');
    const user = new User({
      _id: new mongoose.Types.ObjectId(),
      name: 'Citizen',
      email: 'otpcheck@example.com',
      password: 'hashedpassword',
      role: 'citizen',
      isEmailVerified: false,
      emailVerificationOtpHash: otpHash,
      emailVerificationExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      emailVerificationAttempts: 0,
    });
    user.save = async function () {
      return this;
    };
    User.findOne = async () => user;

    // 4. Incorrect OTP
    const badRes = await dispatchJson(app, {
      path: '/api/auth/verify-email',
      body: { email: 'otpcheck@example.com', otp: '999999' },
    });
    assert.equal(badRes.status, 400);
    assert.equal(user.emailVerificationAttempts, 1);

    // 5. Expired OTP
    user.emailVerificationExpiresAt = new Date(Date.now() - 1000);
    const expRes = await dispatchJson(app, {
      path: '/api/auth/verify-email',
      body: { email: 'otpcheck@example.com', otp: '123456' },
    });
    assert.equal(expRes.status, 400);
    assert.match(expRes.body.message, /expired/i);
  });

  it('7. enforces resend OTP cooldown and sends fresh OTP after cooldown', async () => {
    const user = new User({
      _id: new mongoose.Types.ObjectId(),
      name: 'Cooldown Citizen',
      email: 'cooldown@example.com',
      password: 'hashedpassword',
      role: 'citizen',
      isEmailVerified: false,
      emailVerificationResendAfter: new Date(Date.now() + 45 * 1000),
    });
    user.save = async function () {
      return this;
    };
    User.findOne = async () => user;

    const blockedRes = await dispatchJson(app, {
      path: '/api/auth/resend-verification',
      body: { email: 'cooldown@example.com' },
    });
    assert.equal(blockedRes.status, 429);
    assert.ok(blockedRes.body.retryAfterSeconds > 0);

    user.emailVerificationResendAfter = new Date(Date.now() - 1000);
    let resentOtp = null;
    emailService.sendVerificationOtpEmail = async ({ otp }) => {
      resentOtp = otp;
    };

    const okRes = await dispatchJson(app, {
      path: '/api/auth/resend-verification',
      body: { email: 'cooldown@example.com' },
    });
    assert.equal(okRes.status, 200);
    assert.match(resentOtp, /^\d{6}$/);
  });

  it('8 & 9. rejects nonexistent email verification, duplicate email registration, and rolls back on email failure', async () => {
    // 8. Nonexistent email
    User.findOne = async () => null;
    const unknownVerify = await dispatchJson(app, {
      path: '/api/auth/verify-email',
      body: { email: 'nonexistent@example.com', otp: '123456' },
    });
    assert.equal(unknownVerify.status, 400);

    // 9. Duplicate verified email
    User.findOne = async () => ({ email: 'dup@example.com', isEmailVerified: true });
    const dupRes = await dispatchJson(app, {
      path: '/api/auth/register',
      body: { name: 'Dup', email: 'dup@example.com', password: 'password123' },
    });
    assert.equal(dupRes.status, 409);

    // Email delivery failure rolls back user instead of silently accepting unverified email
    let deletedCalled = false;
    User.findOne = async () => null;
    User.prototype.save = async function () {
      this._id = new mongoose.Types.ObjectId();
      return this;
    };
    User.deleteOne = async () => {
      deletedCalled = true;
    };
    emailService.sendVerificationOtpEmail = async () => {
      const err = new Error('SMTP not configured');
      err.code = 'EMAIL_NOT_CONFIGURED';
      throw err;
    };

    const failMailRes = await dispatchJson(app, {
      path: '/api/auth/register',
      body: { name: 'No Mail', email: 'nomail@example.com', password: 'password123' },
    });
    assert.equal(failMailRes.status, 503);
    assert.equal(deletedCalled, true);
  });

  it('17 & 18. allows existing officer and admin accounts without citizen verification step', async () => {
    for (const role of ['officer', 'admin']) {
      const user = new User({
        _id: new mongoose.Types.ObjectId(),
        name: `Test ${role}`,
        email: `${role}@urbanresolve.gov`,
        password: 'password123',
        role,
      });
      user.comparePassword = async () => true;
      User.findOne = async () => user;

      const loginRes = await dispatchJson(app, {
        path: '/api/auth/login',
        body: { email: `${role}@urbanresolve.gov`, password: 'password123' },
      });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.body.user.role, role);
      assert.ok(loginRes.body.token);
    }
  });
});
