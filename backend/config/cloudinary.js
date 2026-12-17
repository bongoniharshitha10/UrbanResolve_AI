const { v2: cloudinary } = require('cloudinary');

const DEFAULT_FOLDER = 'urbanresolve/complaints';

/**
 * Check whether required Cloudinary credentials are present in environment variables.
 * Never logs or exposes credential values.
 */
const isCloudinaryConfigured = () => {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_CLOUD_NAME.trim() &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_KEY.trim() &&
      process.env.CLOUDINARY_API_SECRET &&
      process.env.CLOUDINARY_API_SECRET.trim()
  );
};

const getCloudinaryFolder = () => {
  const configured = process.env.CLOUDINARY_FOLDER;
  return configured && configured.trim() ? configured.trim() : DEFAULT_FOLDER;
};

const configureCloudinary = () => {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
    api_key: process.env.CLOUDINARY_API_KEY.trim(),
    api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
    secure: true,
  });
};

/**
 * Stream an in-memory image buffer to Cloudinary inside the configured folder.
 * @param {Buffer} fileBuffer
 * @param {Object} options
 * @returns {Promise<Object>}
 */
const uploadComplaintImage = (fileBuffer, options = {}) => {
  return new Promise((resolve, reject) => {
    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
      return reject(new Error('Invalid image buffer provided for upload'));
    }

    if (!isCloudinaryConfigured()) {
      return reject(new Error('Image storage service is not configured'));
    }

    configureCloudinary();

    const folder = options.folder || getCloudinaryFolder();

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        unique_filename: true,
        overwrite: false,
      },
      (error, result) => {
        if (error || !result || !result.secure_url) {
          return reject(new Error('Failed to upload complaint image to cloud storage'));
        }

        return resolve({
          secureUrl: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
          uploadedAt: result.created_at ? new Date(result.created_at) : new Date(),
        });
      }
    );

    uploadStream.end(fileBuffer);
  });
};

/**
 * Delete a Cloudinary image asset by publicId (used for rollback cleanup).
 * @param {string} publicId
 */
const deleteCloudinaryImage = async (publicId) => {
  if (!publicId || typeof publicId !== 'string' || !isCloudinaryConfigured()) {
    return null;
  }

  configureCloudinary();

  try {
    return await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch {
    // Cleanup failure must not mask the original error or leak secrets
    return null;
  }
};

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  getCloudinaryFolder,
  uploadComplaintImage,
  deleteCloudinaryImage,
};
