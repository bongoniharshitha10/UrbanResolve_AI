const multer = require('multer');

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Verify actual binary file signature (magic bytes) for JPEG, PNG, and WebP.
 * Does not trust file extensions or HTTP Content-Type headers alone.
 * @param {Buffer} buffer
 * @returns {'image/jpeg'|'image/png'|'image/webp'|null}
 */
const detectImageSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
};

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (!file || !ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    const err = new Error('Invalid image format. Only JPEG, PNG, and WebP images are allowed');
    err.statusCode = 400;
    return cb(err, false);
  }
  return cb(null, true);
};

const multerUpload = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter,
}).single('image');

/**
 * Express middleware that parses a single required image field named "image"
 * into memory, enforces 5 MB limit (413), and validates both MIME type and
 * binary file signature (400).
 */
const uploadComplaintPhoto = (req, res, next) => {
  multerUpload(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            message: 'Image file size exceeds the 5 MB limit',
          });
        }
        return res.status(400).json({
          message: 'Invalid image upload. Please upload a single image in the "image" field',
        });
      }

      return res.status(err.statusCode || 400).json({
        message: err.message || 'Invalid image upload',
      });
    }

    if (!req.file) {
      return res.status(400).json({
        message: 'Complaint photograph is required',
      });
    }

    if (!req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({
        message: 'Uploaded image file is empty',
      });
    }

    const detectedMime = detectImageSignature(req.file.buffer);
    if (!detectedMime || detectedMime !== req.file.mimetype) {
      return res.status(400).json({
        message: 'Invalid image file signature. File content must match JPEG, PNG, or WebP',
      });
    }

    req.file.detectedMimeType = detectedMime;
    return next();
  });
};

module.exports = {
  MAX_IMAGE_SIZE_BYTES,
  ALLOWED_MIME_TYPES,
  detectImageSignature,
  uploadComplaintPhoto,
};
