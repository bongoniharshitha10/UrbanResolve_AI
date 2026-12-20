const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const cloudinaryService = require('../config/cloudinary');
const complaintRoutes = require('../routes/complaintRoutes');
const { detectImageSignature } = require('../middleware/uploadMiddleware');

// Minimal valid magic-byte buffers (>= 12 bytes)
const VALID_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_WEBP_BUFFER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

/**
 * Dispatch an authentic multipart/form-data FormData payload directly through Express + Multer
 * in-memory (no TCP socket required).
 */
async function dispatchMultipart(app, { path = '/api/complaints', token, formData }) {
  const webReq = new Request(`http://localhost${path}`, {
    method: 'POST',
    body: formData,
  });

  const rawBody = Buffer.from(await webReq.arrayBuffer());
  const contentType = webReq.headers.get('content-type');

  const req = new PassThrough();
  req.method = 'POST';
  req.url = path;
  req.originalUrl = path;
  req.headers = {
    'content-type': contentType,
    'content-length': String(rawBody.length),
  };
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
      PassThrough.prototype.push.call(req, rawBody);
      PassThrough.prototype.push.call(req, null);
    });
  });
}

describe('Phase B: Complaint Multipart Image Upload & Cloudinary Integration', () => {
  let app;

  const originalJwtSecret = process.env.JWT_SECRET;
  const originalFind = Complaint.find;
  const originalSave = Complaint.prototype.save;
  const originalUpload = cloudinaryService.uploadComplaintImage;
  const originalDelete = cloudinaryService.deleteCloudinaryImage;

  const citizenId = new mongoose.Types.ObjectId().toString();
  const officerId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  let citizenToken;
  let officerToken;
  let adminToken;

  before(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase-b-test-secret';
    citizenToken = jwt.sign({ userId: citizenId, role: 'citizen' }, process.env.JWT_SECRET);
    officerToken = jwt.sign({ userId: officerId, role: 'officer' }, process.env.JWT_SECRET);
    adminToken = jwt.sign({ userId: adminId, role: 'admin' }, process.env.JWT_SECRET);

    app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalJwtSecret || 'phase-b-test-secret';
    Complaint.find = originalFind;
    Complaint.prototype.save = originalSave;
    cloudinaryService.uploadComplaintImage = originalUpload;
    cloudinaryService.deleteCloudinaryImage = originalDelete;
  });

  function stubNoDuplicatesAndSave() {
    Complaint.find = () => ({
      select: () => Promise.resolve([]),
    });
    Complaint.prototype.save = async function () {
      return this;
    };
  }

  function buildComplaintForm({
    buffer,
    filename = 'pothole.jpg',
    mime = 'image/jpeg',
    includeImage = true,
    description = 'Deep pothole near main intersection',
    category = 'Roads & Footpaths',
    severity = 'High',
    latitude = '12.971598',
    longitude = '77.594566',
  } = {}) {
    const form = new FormData();
    if (includeImage && buffer) {
      form.append('image', new Blob([buffer], { type: mime }), filename);
    }
    if (description !== undefined) form.append('description', description);
    if (category !== undefined) form.append('category', category);
    if (severity !== undefined) form.append('severity', severity);
    if (latitude !== undefined) form.append('latitude', latitude);
    if (longitude !== undefined) form.append('longitude', longitude);
    return form;
  }

  it('rejects requests missing the complaint photograph (HTTP 400)', async () => {
    const form = buildComplaintForm({ includeImage: false });
    const res = await dispatchMultipart(app, { token: citizenToken, formData: form });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /photograph is required/i);
  });

  it('rejects oversized images exceeding 5 MB (HTTP 413)', async () => {
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    VALID_JPEG_BUFFER.copy(oversized, 0);
    const form = buildComplaintForm({
      buffer: oversized,
      filename: 'huge.jpg',
      mime: 'image/jpeg',
    });

    const res = await dispatchMultipart(app, { token: citizenToken, formData: form });
    assert.equal(res.status, 413);
    assert.match(res.data.message, /5 MB/i);
  });

  it('rejects disallowed MIME types such as text/plain (HTTP 400)', async () => {
    const form = buildComplaintForm({
      buffer: Buffer.from('not an image at all'),
      filename: 'notes.txt',
      mime: 'text/plain',
    });

    const res = await dispatchMultipart(app, { token: citizenToken, formData: form });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /JPEG, PNG, and WebP/i);
  });

  it('rejects spoofed MIME type when binary file signature does not match (HTTP 400)', async () => {
    const fakeJpeg = buildComplaintForm({
      buffer: Buffer.from('MALICIOUS_PAYLOAD_OR_TEXT_SPOOFED_AS_JPEG'),
      filename: 'fake.jpg',
      mime: 'image/jpeg',
    });
    const res1 = await dispatchMultipart(app, { token: citizenToken, formData: fakeJpeg });
    assert.equal(res1.status, 400);
    assert.match(res1.data.message, /signature/i);

    const mismatched = buildComplaintForm({
      buffer: VALID_PNG_BUFFER,
      filename: 'actually-png.jpg',
      mime: 'image/jpeg',
    });
    const res2 = await dispatchMultipart(app, { token: citizenToken, formData: mismatched });
    assert.equal(res2.status, 400);

    assert.equal(detectImageSignature(VALID_JPEG_BUFFER), 'image/jpeg');
    assert.equal(detectImageSignature(VALID_PNG_BUFFER), 'image/png');
    assert.equal(detectImageSignature(VALID_WEBP_BUFFER), 'image/webp');
    assert.equal(detectImageSignature(Buffer.from('plain text')), null);
  });

  it('accepts valid JPEG, PNG, and WebP uploads and saves Cloudinary URL and metadata', async () => {
    stubNoDuplicatesAndSave();

    const cases = [
      { buffer: VALID_JPEG_BUFFER, filename: 'road.jpg', mime: 'image/jpeg', format: 'jpg' },
      { buffer: VALID_PNG_BUFFER, filename: 'trash.png', mime: 'image/png', format: 'png' },
      { buffer: VALID_WEBP_BUFFER, filename: 'drain.webp', mime: 'image/webp', format: 'webp' },
    ];

    for (const item of cases) {
      let uploadedBufferSize = 0;
      cloudinaryService.uploadComplaintImage = async (buf) => {
        uploadedBufferSize = buf.length;
        return {
          secureUrl: `https://res.cloudinary.com/demo/image/upload/urbanresolve/complaints/${item.filename}`,
          publicId: `urbanresolve/complaints/${item.filename}`,
          format: item.format,
          width: 800,
          height: 600,
          bytes: buf.length,
          uploadedAt: new Date('2026-12-01T12:00:00Z'),
        };
      };

      const form = buildComplaintForm({
        buffer: item.buffer,
        filename: item.filename,
        mime: item.mime,
      });

      const res = await dispatchMultipart(app, { token: citizenToken, formData: form });

      assert.equal(res.status, 201);
      assert.equal(uploadedBufferSize, item.buffer.length);
      assert.equal(
        res.data.complaint.imageUrl,
        `https://res.cloudinary.com/demo/image/upload/urbanresolve/complaints/${item.filename}`
      );
      assert.equal(res.data.complaint.imageMetadata.publicId, `urbanresolve/complaints/${item.filename}`);
      assert.equal(res.data.complaint.imageMetadata.format, item.format);
      assert.equal(res.data.complaint.imageMetadata.width, 800);
      assert.equal(res.data.complaint.imageMetadata.height, 600);
      assert.equal(res.data.complaint.imageMetadata.bytes, item.buffer.length);
      assert.equal(res.data.complaint.imageMetadata.originalFilename, item.filename);
      assert.ok(res.data.complaint.imageMetadata.uploadedAt);
      assert.deepEqual(res.data.complaint.location, {
        type: 'Point',
        coordinates: [77.594566, 12.971598],
      });
    }
  });

  it('handles Cloudinary upload failure safely without creating complaint records', async () => {
    let saveCalled = false;
    Complaint.find = () => ({ select: () => Promise.resolve([]) });
    Complaint.prototype.save = async function () {
      saveCalled = true;
      return this;
    };

    cloudinaryService.uploadComplaintImage = async () => {
      throw new Error('Simulated Cloudinary outage');
    };

    const form = buildComplaintForm({ buffer: VALID_JPEG_BUFFER });
    const res = await dispatchMultipart(app, { token: citizenToken, formData: form });

    assert.equal(res.status, 502);
    assert.equal(saveCalled, false);
    assert.match(res.data.message, /failed to upload complaint photograph/i);
  });

  it('deletes the uploaded Cloudinary asset if MongoDB save fails', async () => {
    const deletedPublicIds = [];
    Complaint.find = () => ({ select: () => Promise.resolve([]) });
    Complaint.prototype.save = async () => {
      throw new Error('Simulated MongoDB write failure');
    };

    cloudinaryService.uploadComplaintImage = async () => ({
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/urbanresolve/complaints/rollback.jpg',
      publicId: 'urbanresolve/complaints/rollback123',
      format: 'jpg',
      width: 640,
      height: 480,
      bytes: 12,
      uploadedAt: new Date(),
    });
    cloudinaryService.deleteCloudinaryImage = async (publicId) => {
      deletedPublicIds.push(publicId);
      return { result: 'ok' };
    };

    const form = buildComplaintForm({ buffer: VALID_JPEG_BUFFER });
    const res = await dispatchMultipart(app, { token: citizenToken, formData: form });

    assert.equal(res.status, 500);
    assert.deepEqual(deletedPublicIds, ['urbanresolve/complaints/rollback123']);
    assert.match(res.data.message, /error occurred while creating/i);
  });

  it('flags nearby duplicate complaint for review while still uploading and saving', async () => {
    let uploadCalled = false;
    const existingId = new mongoose.Types.ObjectId().toString();
    Complaint.find = () => ({
      select: () =>
        Promise.resolve([
          {
            _id: existingId,
            category: 'Roads & Footpaths',
            status: 'Reported',
            description: 'Existing pothole nearby',
          },
        ]),
    });
    Complaint.prototype.save = async function () {
      return this;
    };

    cloudinaryService.uploadComplaintImage = async () => {
      uploadCalled = true;
      return {
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/urbanresolve/complaints/dup.jpg',
        publicId: 'urbanresolve/complaints/dup123',
        format: 'jpg',
        width: 640,
        height: 480,
        bytes: 12,
        uploadedAt: new Date(),
      };
    };

    const form = buildComplaintForm({ buffer: VALID_JPEG_BUFFER });
    const res = await dispatchMultipart(app, { token: citizenToken, formData: form });

    assert.equal(res.status, 201);
    assert.equal(res.data.isDuplicateFlagged, true);
    assert.equal(res.data.potentialDuplicates.length, 1);
    assert.equal(res.data.complaint.duplicateCheck.isDuplicate, true);
    assert.equal(String(res.data.complaint.duplicateCheck.duplicateOf), existingId);
    assert.equal(uploadCalled, true);
  });

  it('rejects unauthenticated and non-citizen roles (officer and admin)', async () => {
    const unauthRes = await dispatchMultipart(app, {
      formData: buildComplaintForm({ buffer: VALID_JPEG_BUFFER }),
    });
    assert.equal(unauthRes.status, 401);

    for (const token of [officerToken, adminToken]) {
      const roleRes = await dispatchMultipart(app, {
        token,
        formData: buildComplaintForm({ buffer: VALID_JPEG_BUFFER }),
      });
      assert.equal(roleRes.status, 403);
    }
  });

  it('handles missing Cloudinary configuration gracefully without crashing', async () => {
    const prevName = process.env.CLOUDINARY_CLOUD_NAME;
    const prevKey = process.env.CLOUDINARY_API_KEY;
    const prevSecret = process.env.CLOUDINARY_API_SECRET;

    try {
      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;

      assert.equal(cloudinaryService.isCloudinaryConfigured(), false);
      await assert.rejects(
        () => cloudinaryService.uploadComplaintImage(VALID_JPEG_BUFFER),
        /not configured/i
      );
    } finally {
      if (prevName !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevName;
      if (prevKey !== undefined) process.env.CLOUDINARY_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.CLOUDINARY_API_SECRET = prevSecret;
    }
  });
});
