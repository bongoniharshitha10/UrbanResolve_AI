const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const cloudinaryService = require('../config/cloudinary');

const ALLOWED_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
const DUPLICATE_RADIUS_METERS = 100;
const ACTIVE_STATUSES = ['Reported', 'Verified', 'Assigned', 'In Progress'];

/**
 * Validate that an optional URL string uses http:// or https://
 */
const isValidHttpUrl = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Parse a coordinate value from either a JSON number or a multipart form string.
 */
const parseCoordinate = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return NaN;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
};

/**
 * Create a new civic complaint with validated photograph upload to Cloudinary
 * Access: Private (Citizen only)
 */
const createComplaint = async (req, res) => {
  try {
    const citizenId = req.user && req.user.userId;
    if (!citizenId) {
      return res.status(401).json({
        message: 'Not authorized, citizen identification missing',
      });
    }

    let { description, location, category, severity, imageUrl, latitude: rawLat, longitude: rawLng } = req.body || {};

    // Validate description
    if (!description || typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({
        message: 'Description is required and cannot be empty',
      });
    }

    // Parse location from either GeoJSON object/string or multipart latitude/longitude fields
    let longitude;
    let latitude;

    if (rawLat !== undefined || rawLng !== undefined) {
      latitude = parseCoordinate(rawLat);
      longitude = parseCoordinate(rawLng);

      if (Number.isNaN(longitude) || Number.isNaN(latitude)) {
        return res.status(400).json({
          message: 'Coordinates must contain valid numbers for latitude and longitude',
        });
      }
    } else {
      if (typeof location === 'string') {
        try {
          location = JSON.parse(location);
        } catch {
          return res.status(400).json({
            message: 'Location must be a valid GeoJSON Point object',
          });
        }
      }

      if (!location || typeof location !== 'object') {
        return res.status(400).json({
          message: 'Location is required and must be an object',
        });
      }

      if (location.type !== 'Point') {
        return res.status(400).json({
          message: 'Location type must be "Point"',
        });
      }

      if (!Array.isArray(location.coordinates) || location.coordinates.length !== 2) {
        return res.status(400).json({
          message: 'Location coordinates must be an array of two numbers: [longitude, latitude]',
        });
      }

      longitude = parseCoordinate(location.coordinates[0]);
      latitude = parseCoordinate(location.coordinates[1]);

      if (Number.isNaN(longitude) || Number.isNaN(latitude)) {
        return res.status(400).json({
          message: 'Coordinates must contain valid numbers for longitude and latitude',
        });
      }
    }

    if (longitude < -180 || longitude > 180) {
      return res.status(400).json({
        message: 'Longitude must be between -180 and 180 degrees',
      });
    }

    if (latitude < -90 || latitude > 90) {
      return res.status(400).json({
        message: 'Latitude must be between -90 and 90 degrees',
      });
    }

    // Validate optional severity if provided
    if (severity && !ALLOWED_SEVERITIES.includes(severity)) {
      return res.status(400).json({
        message: `Invalid severity. Allowed values are: ${ALLOWED_SEVERITIES.join(', ')}`,
      });
    }

    const trimmedCategory = typeof category === 'string' && category.trim() ? category.trim() : undefined;

    // Validate optional imageUrl if provided without file upload
    if (imageUrl !== undefined && imageUrl !== null) {
      if (typeof imageUrl !== 'string') {
        return res.status(400).json({
          message: 'Image URL must be a string',
        });
      }
      const trimmedImageUrl = imageUrl.trim();
      if (trimmedImageUrl && !isValidHttpUrl(trimmedImageUrl)) {
        return res.status(400).json({
          message: 'Image URL must use http:// or https://',
        });
      }
    }

    // Ensure an uploaded photograph is present before proceeding
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        message: 'Complaint photograph is required',
      });
    }

    // Check for potential duplicate complaints within DUPLICATE_RADIUS_METERS before uploading to Cloudinary
    const duplicateQuery = {
      status: { $in: ACTIVE_STATUSES },
      location: {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [longitude, latitude],
          },
          $maxDistance: DUPLICATE_RADIUS_METERS,
        },
      },
    };

    if (trimmedCategory) {
      duplicateQuery.category = trimmedCategory;
    }

    const potentialDuplicates = await Complaint.find(duplicateQuery)
      .select('_id category status description location createdAt');

    if (potentialDuplicates.length > 0) {
      return res.status(200).json({
        isDuplicate: true,
        message: 'Potential duplicate complaints found',
        matches: potentialDuplicates,
      });
    }

    // Upload validated image buffer to Cloudinary
    let uploadResult;
    try {
      uploadResult = await cloudinaryService.uploadComplaintImage(req.file.buffer);
    } catch {
      return res.status(502).json({
        message: 'Failed to upload complaint photograph. Please try again later.',
      });
    }

    // Create complaint document with strictly server-controlled fields
    const complaint = new Complaint({
      citizen: citizenId,
      description: description.trim(),
      category: trimmedCategory,
      severity: severity || undefined,
      imageUrl: uploadResult.secureUrl,
      imageMetadata: {
        publicId: uploadResult.publicId,
        format: uploadResult.format,
        width: uploadResult.width,
        height: uploadResult.height,
        bytes: uploadResult.bytes,
        originalFilename: req.file.originalname,
        uploadedAt: uploadResult.uploadedAt || new Date(),
      },
      location: {
        type: 'Point',
        coordinates: [longitude, latitude],
      },
    });

    try {
      const savedComplaint = await complaint.save();
      return res.status(201).json({
        message: 'Complaint created successfully',
        complaint: savedComplaint,
      });
    } catch {
      // Roll back Cloudinary asset if MongoDB save fails
      await cloudinaryService.deleteCloudinaryImage(uploadResult.publicId);
      return res.status(500).json({
        message: 'An error occurred while creating the complaint',
      });
    }
  } catch {
    return res.status(500).json({
      message: 'An error occurred while creating the complaint',
    });
  }
};

/**
 * Retrieve complaints submitted by the authenticated citizen
 * Access: Private (Citizen only)
 */
const getMyComplaints = async (req, res) => {
  try {
    const citizenId = req.user && req.user.userId;
    if (!citizenId) {
      return res.status(401).json({
        message: 'Not authorized, citizen identification missing',
      });
    }

    const complaints = await Complaint.find({ citizen: citizenId }).sort({ createdAt: -1 });

    return res.status(200).json(complaints);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while retrieving complaints',
    });
  }
};

/**
 * Retrieve a specific complaint by ID with role-based access control
 * - Citizen: Can only retrieve own complaint
 * - Officer: Can retrieve any complaint
 * - Admin: Can retrieve any complaint
 * Access: Private (Citizen, Officer, Admin)
 */
const getComplaintById = async (req, res) => {
  try {
    const user = req.user;
    if (!user || !user.userId || !user.role) {
      return res.status(401).json({
        message: 'Not authorized, user profile missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    let query;

    if (user.role === 'citizen') {
      query = { _id: id, citizen: user.userId };
    } else if (user.role === 'officer' || user.role === 'admin') {
      query = { _id: id };
    } else {
      return res.status(403).json({
        message: 'Access forbidden: insufficient role permissions',
      });
    }

    const complaint = await Complaint.findOne(query);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    return res.status(200).json(complaint);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while retrieving the complaint',
    });
  }
};

/**
 * Retrieve complaint queue for municipal officers
 * Access: Private (Officer only)
 */
const getOfficerComplaints = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const complaints = await Complaint.find().sort({ createdAt: -1 });

    return res.status(200).json(complaints);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while retrieving the complaint queue',
    });
  }
};

/**
 * Verify a complaint (Reported -> Verified) by an authorized municipal officer
 * Access: Private (Officer only)
 */
const verifyComplaint = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    const complaint = await Complaint.findById(id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    // Only Reported complaints may be verified
    if (complaint.status !== 'Reported') {
      return res.status(409).json({
        message: 'Complaint cannot be verified in its current status',
      });
    }

    complaint.status = 'Verified';
    complaint.verifiedBy = officerId;
    complaint.verifiedAt = new Date();

    const updatedComplaint = await complaint.save();

    return res.status(200).json(updatedComplaint);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while verifying the complaint',
    });
  }
};

/**
 * Assign a verified complaint (Verified -> Assigned) to a municipal field team
 * Access: Private (Officer only)
 */
const assignComplaint = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format for complaint ID
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    const { assignedTeamName, assignedTeamId } = req.body || {};

    if (!assignedTeamName || typeof assignedTeamName !== 'string' || !assignedTeamName.trim()) {
      return res.status(400).json({
        message: 'Municipal field team name is required and cannot be empty',
      });
    }

    if (assignedTeamId !== undefined && assignedTeamId !== null && typeof assignedTeamId !== 'string') {
      return res.status(400).json({
        message: 'Field team identifier must be a string',
      });
    }

    // Look up the complaint
    const complaint = await Complaint.findById(id);
    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    // Only Verified complaints may be assigned
    if (complaint.status !== 'Verified') {
      return res.status(409).json({
        message: 'Complaint cannot be assigned in its current status',
      });
    }

    // Update field-team assignment details
    complaint.status = 'Assigned';
    complaint.assignedTeamName = assignedTeamName.trim();
    if (typeof assignedTeamId === 'string' && assignedTeamId.trim()) {
      complaint.assignedTeamId = assignedTeamId.trim();
    } else {
      complaint.assignedTeamId = undefined;
    }
    complaint.assignedBy = officerId;
    complaint.assignedAt = new Date();

    const updatedComplaint = await complaint.save();

    return res.status(200).json(updatedComplaint);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while assigning the complaint',
    });
  }
};

/**
 * Start work on an assigned complaint (Assigned -> In Progress) by an authorized municipal officer
 * Access: Private (Officer only)
 */
const startComplaint = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format before database lookup
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    const complaint = await Complaint.findById(id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    // Only Assigned complaints may be started
    if (complaint.status !== 'Assigned') {
      return res.status(409).json({
        message: 'Complaint cannot be started in its current status',
      });
    }

    // Transition status to In Progress
    complaint.status = 'In Progress';
    complaint.startedBy = officerId;
    complaint.startedAt = new Date();

    const updatedComplaint = await complaint.save();

    return res.status(200).json(updatedComplaint);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while starting the complaint',
    });
  }
};

/**
 * Confirm resolution of an in-progress complaint (In Progress -> Resolved) by an authorized municipal officer
 * Access: Private (Officer only)
 */
const resolveComplaint = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format before database lookup
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    const complaint = await Complaint.findById(id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    // Only In Progress complaints may be resolved
    if (complaint.status !== 'In Progress') {
      return res.status(409).json({
        message: 'Complaint cannot be resolved in its current status',
      });
    }

    const { resolutionNote, resolvedImageUrl } = req.body || {};

    // Validate optional resolutionNote
    if (resolutionNote !== undefined && resolutionNote !== null) {
      if (typeof resolutionNote !== 'string') {
        return res.status(400).json({
          message: 'Resolution note must be a string',
        });
      }
      complaint.resolutionNote = resolutionNote.trim();
    }

    // Validate optional resolvedImageUrl
    if (resolvedImageUrl !== undefined && resolvedImageUrl !== null) {
      if (typeof resolvedImageUrl !== 'string') {
        return res.status(400).json({
          message: 'Resolved image URL must be a string',
        });
      }
      const trimmedResolvedUrl = resolvedImageUrl.trim();
      if (trimmedResolvedUrl) {
        if (!isValidHttpUrl(trimmedResolvedUrl)) {
          return res.status(400).json({
            message: 'Resolved image URL must use http:// or https://',
          });
        }
        complaint.resolvedImageUrl = trimmedResolvedUrl;
      } else {
        complaint.resolvedImageUrl = undefined;
      }
    }

    // Server-controlled transition to Resolved
    complaint.status = 'Resolved';
    complaint.resolvedBy = officerId;
    complaint.resolvedAt = new Date();

    const updatedComplaint = await complaint.save();

    return res.status(200).json(updatedComplaint);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while resolving the complaint',
    });
  }
};

module.exports = {
  createComplaint,
  getMyComplaints,
  getComplaintById,
  getOfficerComplaints,
  verifyComplaint,
  assignComplaint,
  startComplaint,
  resolveComplaint,
};



