const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const cloudinaryService = require('../config/cloudinary');
const aiService = require('../services/aiService');
const routingService = require('../services/routingService');
const priorityService = require('../services/priorityService');
const streetViewService = require('../services/streetViewService');

const ALLOWED_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
const DUPLICATE_RADIUS_METERS = 100;
const ACTIVE_STATUSES = ['Reported', 'Verified', 'Assigned', 'In Progress'];
const WITHDRAWABLE_STATUSES = ['Reported', 'Verified'];

const haversineDistanceMeters = (lat1, lng1, lat2, lng2) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const formatPublicDuplicateMatches = (rows, latitude, longitude) =>
  (Array.isArray(rows) ? rows : []).map((doc) => {
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    const coords = Array.isArray(obj.location?.coordinates) ? obj.location.coordinates : [];
    const distanceMeters =
      coords.length === 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number'
        ? haversineDistanceMeters(latitude, longitude, coords[1], coords[0])
        : null;
    return {
      _id: obj._id,
      ticketCode: `#${String(obj._id).slice(-6)}`,
      category: obj.category || 'Civic Issue',
      description: obj.description,
      status: obj.status || 'Reported',
      areaLabel: routingService.formatCommunityLocation(obj),
      distanceMeters,
      createdAt: obj.createdAt,
    };
  });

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

    // Check for potential duplicate complaints within DUPLICATE_RADIUS_METERS.
    // Matching complaints flag the new report for review instead of blocking submission.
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
      .select('_id category status description location areaName ward zone createdAt');

    const hasPotentialDuplicates = Array.isArray(potentialDuplicates) && potentialDuplicates.length > 0;
    const confirmSeparateRaw = req.body && req.body.confirmSeparateIssue;
    const requiresExplicitDupConfirm =
      confirmSeparateRaw === 'require_confirmation' || confirmSeparateRaw === false || confirmSeparateRaw === 'false';

    if (hasPotentialDuplicates && requiresExplicitDupConfirm) {
      return res.status(409).json({
        code: 'DUPLICATE_CONFIRMATION_REQUIRED',
        message: 'A similar complaint may already have been reported nearby.',
        potentialDuplicates: formatPublicDuplicateMatches(potentialDuplicates, latitude, longitude),
      });
    }

    const duplicateCheckData = hasPotentialDuplicates
      ? {
        isDuplicate: true,
        duplicateOf: potentialDuplicates[0]._id,
      }
      : {
        isDuplicate: false,
      };

    // Upload validated image buffer to Cloudinary
    let uploadResult;
    try {
      uploadResult = await cloudinaryService.uploadComplaintImage(req.file.buffer);
    } catch {
      return res.status(502).json({
        message: 'Failed to upload complaint photograph. Please try again later.',
      });
    }

    // Run non-blocking AI civic issue analysis on the uploaded image buffer
    let aiResult = null;
    if (req.file && Buffer.isBuffer(req.file.buffer) && req.file.buffer.length > 0) {
      try {
        aiResult = await aiService.detectCivicIssue(req.file.buffer, {
          mimeType: req.file.mimetype,
          filename: req.file.originalname,
        });
      } catch {
        aiResult = null;
      }
    }

    let aiDetectionData;
    let aiSeverityValue;
    let aiAnalysisStatus = 'unavailable';
    let aiDerivedCategory;
    if (aiResult && aiResult.available === true && aiResult.supportsCivicDetection === true) {
      const hasDetectedIssue = Boolean(aiResult.primaryIssue)
        || (Array.isArray(aiResult.detections) && aiResult.detections.length > 0);
      aiAnalysisStatus = hasDetectedIssue ? 'issue_detected' : 'no_issue_detected';

      const aiRouting =
        hasDetectedIssue && typeof routingService.resolveAiRouting === 'function'
          ? routingService.resolveAiRouting(aiResult.primaryIssue, aiResult.confidence)
          : null;
      const suggestedCategory = aiRouting ? aiRouting.category : aiResult.mappedCategory;
      if (aiRouting && aiRouting.category) {
        aiDerivedCategory = aiRouting.category;
      } else if (aiResult.mappedCategory) {
        aiDerivedCategory = aiResult.mappedCategory;
      }
      const isLowConfidence = Boolean(
        aiRouting ? aiRouting.isLowConfidence : aiResult.isLowConfidence
      );

      aiDetectionData = {
        detectedObject: aiResult.primaryIssue || undefined,
        primaryIssue: aiResult.primaryIssue || undefined,
        suggestedCategory: suggestedCategory || undefined,
        confidence: typeof aiResult.confidence === 'number' ? aiResult.confidence : undefined,
        detections: Array.isArray(aiResult.detections) ? aiResult.detections : [],
        severityScore: typeof aiResult.severityScore === 'number' ? aiResult.severityScore : undefined,
        severityExplanation: aiResult.severityExplanation || undefined,
        modelVersion: aiResult.modelVersion || undefined,
        supportsCivicDetection: true,
        isLowConfidence,
        needsManualVerification: !hasDetectedIssue || isLowConfidence,
        analyzedAt: new Date(),
      };
      if (aiResult.aiSeverity) {
        aiSeverityValue = aiResult.aiSeverity;
      }
    } else if (aiResult && aiResult.available === true && aiResult.supportsCivicDetection === false) {
      aiAnalysisStatus = 'unsupported_model';
    }

    // Preserve explicit citizen-selected category; otherwise derive from valid AI prediction
    const effectiveCategory = trimmedCategory || aiDerivedCategory || undefined;

    // Compute deterministic department, ward, and zone routing (non-blocking)
    let routing = {
      department: routingService.DEFAULT_DEPARTMENT,
      ward: routingService.UNASSIGNED_VALUE,
      zone: routingService.UNASSIGNED_VALUE,
    };
    try {
      routing = routingService.routeComplaint({
        category: effectiveCategory,
        latitude,
        longitude,
      });
      if (effectiveCategory && typeof routingService.resolveDepartmentAsync === 'function') {
        routing.department = await routingService.resolveDepartmentAsync(effectiveCategory);
      }
    } catch {
      // Routing failure must never prevent complaint submission
    }

    // Compute deterministic priority score (non-blocking)
    let areaName = null;
    try {
      areaName = await routingService.resolveAreaName(latitude, longitude);
    } catch {
      areaName = null;
    }

    let priority = {
      priorityScore: priorityService.NEUTRAL_SEVERITY_SCORE,
      priorityLevel: 'Medium',
    };
    try {
      priority = priorityService.calculatePriority({
        aiSeverity: aiSeverityValue,
        supportCount: 0,
        createdAt: new Date(),
        status: 'Reported',
      });
    } catch {
      // Priority calculation failure must never prevent complaint submission
    }

    // Create complaint document with strictly server-controlled fields
    // Citizen's explicit category is preserved; otherwise AI-detected category is used
    const complaint = new Complaint({
      citizen: citizenId,
      description: description.trim(),
      category: effectiveCategory,
      severity: severity || undefined,
      department: routing.department,
      ward: routing.ward,
      zone: routing.zone,
      areaName: areaName || undefined,
      priorityScore: priority.priorityScore,
      priorityLevel: priority.priorityLevel,
      priorityUpdatedAt: new Date(),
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
      duplicateCheck: duplicateCheckData,
      aiAnalysisStatus,
      ...(aiDetectionData ? { aiDetection: aiDetectionData } : {}),
      ...(aiSeverityValue ? { aiSeverity: aiSeverityValue } : {}),
    });

    try {
      const savedComplaint = await complaint.save();
      return res.status(201).json({
        message: hasPotentialDuplicates
          ? 'Complaint created and flagged for duplicate review'
          : 'Complaint created successfully',
        isDuplicateFlagged: hasPotentialDuplicates,
        potentialDuplicates: hasPotentialDuplicates ? potentialDuplicates : [],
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

    if (user.role === 'officer' && !isOfficerAuthorizedForComplaint(complaint, user.userId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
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
 * Check whether an officer is allowed to access/modify a complaint.
 * Unassigned complaints are accessible; complaints assigned to another officer are restricted.
 */
const isOfficerAuthorizedForComplaint = (complaint, officerId) => {
  if (!complaint || !complaint.assignedTo) {
    return true;
  }
  const assignedOfficerId = complaint.assignedTo._id || complaint.assignedTo;
  return String(assignedOfficerId) === String(officerId);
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

    const complaints = await Complaint.find({
      status: { $ne: 'Withdrawn' },
      $or: [
        { assignedTo: null },
        { assignedTo: { $exists: false } },
        { assignedTo: officerId },
      ],
    }).sort({
      priorityScore: -1,
      createdAt: 1,
    });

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

    if (!isOfficerAuthorizedForComplaint(complaint, officerId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
      });
    }

    // Only Reported complaints may be verified
    if (complaint.status !== 'Reported') {
      return res.status(409).json({
        message: 'Complaint cannot be verified in its current status',
      });
    }

    const { category: officerCategory, department: officerDepartment } = req.body || {};

    if (officerCategory !== undefined && officerCategory !== null && typeof officerCategory !== 'string') {
      return res.status(400).json({
        message: 'Category must be a valid string',
      });
    }
    if (officerDepartment !== undefined && officerDepartment !== null && typeof officerDepartment !== 'string') {
      return res.status(400).json({
        message: 'Department must be a valid string',
      });
    }

    const trimmedOfficerCategory = typeof officerCategory === 'string' ? officerCategory.trim() : '';
    const trimmedOfficerDepartment = typeof officerDepartment === 'string' ? officerDepartment.trim() : '';

    if (trimmedOfficerCategory) {
      complaint.category = trimmedOfficerCategory;
      if (!trimmedOfficerDepartment) {
        complaint.department =
          typeof routingService.resolveDepartmentAsync === 'function'
            ? await routingService.resolveDepartmentAsync(trimmedOfficerCategory)
            : routingService.resolveDepartment(trimmedOfficerCategory);
      }
    }

    if (trimmedOfficerDepartment) {
      complaint.department = trimmedOfficerDepartment;
    }

    if (complaint.aiDetection && typeof complaint.aiDetection === 'object') {
      complaint.aiDetection.needsManualVerification = false;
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

    if (!isOfficerAuthorizedForComplaint(complaint, officerId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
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

    if (!isOfficerAuthorizedForComplaint(complaint, officerId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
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

    if (!isOfficerAuthorizedForComplaint(complaint, officerId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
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

/**
 * Allow an authenticated citizen to support an existing complaint once
 * Access: Private (Citizen only)
 */
const supportComplaint = async (req, res) => {
  try {
    const citizenId = req.user && req.user.userId;
    if (!citizenId) {
      return res.status(401).json({
        message: 'Not authorized, citizen identification missing',
      });
    }

    const { id } = req.params;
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

    if (complaint.citizen && String(complaint.citizen) === String(citizenId)) {
      return res.status(400).json({
        message: 'You cannot support your own complaint',
      });
    }

    if (complaint.status === 'Withdrawn') {
      return res.status(409).json({
        message: 'Withdrawn complaints cannot be supported',
      });
    }

    const existingSupporters = Array.isArray(complaint.supporters) ? complaint.supporters : [];
    if (existingSupporters.some((supId) => String(supId) === String(citizenId))) {
      return res.status(409).json({
        message: 'You have already supported this complaint',
      });
    }

    complaint.supporters = [...existingSupporters, citizenId];
    const currentCount =
      typeof complaint.supportCount === 'number' ? complaint.supportCount : existingSupporters.length;
    complaint.supportCount = currentCount + 1;

    try {
      const recalculated = priorityService.calculatePriority(complaint);
      complaint.priorityScore = recalculated.priorityScore;
      complaint.priorityLevel = recalculated.priorityLevel;
      complaint.priorityUpdatedAt = new Date();
    } catch {
      // Priority recalculation failure must not block support operation
    }

    await complaint.save();

    return res.status(200).json({
      message: 'Complaint supported successfully',
      complaintId: complaint._id,
      supportCount: complaint.supportCount,
      priorityScore: complaint.priorityScore,
      priorityLevel: complaint.priorityLevel,
      supportedByCurrentUser: true,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while supporting the complaint',
    });
  }
};

/**
 * Check Google Street View 360° imagery availability for a complaint's coordinates.
 * Stores metadata on complaint.locationVerification without auto-verifying status.
 * Access: Private (Officer only)
 */
const checkComplaintStreetView = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const { id } = req.params;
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

    if (!isOfficerAuthorizedForComplaint(complaint, officerId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
      });
    }

    const coords = complaint.location && Array.isArray(complaint.location.coordinates)
      ? complaint.location.coordinates
      : [];
    const longitude = typeof coords[0] === 'number' ? coords[0] : NaN;
    const latitude = typeof coords[1] === 'number' ? coords[1] : NaN;

    if (!streetViewService.isValidCoordinates(latitude, longitude)) {
      return res.status(400).json({
        message: 'Complaint does not have valid coordinates for Street View lookup',
      });
    }

    const result = await streetViewService.checkStreetViewAvailability(latitude, longitude);
    const checkedAt = new Date();
    const existingVerified = Boolean(
      complaint.locationVerification && complaint.locationVerification.verified === true
    );

    complaint.locationVerification = {
      verified: existingVerified,
      status: result.status,
      source: result.source,
      imageryDate: result.imageryDate || undefined,
      panoId: result.panoId || undefined,
      referenceUrl: result.referenceUrl || undefined,
      note: result.note,
      checkedAt,
    };

    await complaint.save();

    return res.status(200).json({
      complaintId: complaint._id,
      status: result.status,
      available: result.available,
      imageryDate: result.imageryDate || null,
      referenceUrl: result.referenceUrl || null,
      officerImageProxyUrl: result.available ? `/api/complaints/${complaint._id}/street-view/image` : null,
      note: result.note,
      error: result.error || null,
      locationVerification: complaint.locationVerification,
      complaintStatus: complaint.status,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while checking Street View availability',
    });
  }
};

/**
 * Stream Street View Static image bytes for authorized officer review
 * without exposing GOOGLE_MAPS_API_KEY to the client.
 * Access: Private (Officer only)
 */
const getComplaintStreetViewImage = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({ message: 'Not authorized, officer identification missing' });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid complaint ID format' });
    }

    const complaint = await Complaint.findById(id);
    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }

    if (!isOfficerAuthorizedForComplaint(complaint, officerId)) {
      return res.status(403).json({
        message: 'Access forbidden: complaint is assigned to another officer',
      });
    }

    const coords = complaint.location && Array.isArray(complaint.location.coordinates)
      ? complaint.location.coordinates
      : [];
    const longitude = typeof coords[0] === 'number' ? coords[0] : NaN;
    const latitude = typeof coords[1] === 'number' ? coords[1] : NaN;

    const imageResult = await streetViewService.fetchStreetViewImageBuffer(latitude, longitude);
    if (!imageResult.ok) {
      return res.status(imageResult.statusCode).json({ message: imageResult.error });
    }

    res.setHeader('Content-Type', imageResult.contentType);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(imageResult.buffer);
  } catch {
    return res.status(500).json({
      message: 'An error occurred while retrieving Street View imagery',
    });
  }
};

/**
 * Retrieve paginated community complaints submitted by other citizens
 * Excludes own complaints and private citizen/location details.
 * Access: Private (Citizen only)
 */
const getCommunityComplaints = async (req, res) => {
  try {
    const citizenId = req.user && req.user.userId;
    if (!citizenId) {
      return res.status(401).json({
        message: 'Not authorized, citizen identification missing',
      });
    }

    const { page: rawPage = '1', limit: rawLimit = '10', category, status } = req.query || {};
    const page = Number(rawPage);
    const limit = Number(rawLimit);
    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({ message: 'Page must be a positive integer' });
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return res.status(400).json({ message: 'Limit must be an integer between 1 and 50' });
    }

    const ALLOWED_STATUSES = ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved'];
    const filter = {
      citizen: { $ne: citizenId },
    };

    if (status) {
      if (!ALLOWED_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter' });
      }
      filter.status = status;
    } else {
      filter.status = { $in: ACTIVE_STATUSES };
    }

    if (typeof category === 'string' && category.trim()) {
      filter.category = category.trim();
    }

    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      Complaint.find(filter)
        .select(
          '_id category description imageUrl status priorityLevel priorityScore department ward zone areaName supportCount supporters duplicateCheck createdAt'
        )
        .sort({ priorityScore: -1, createdAt: 1 })
        .skip(skip)
        .limit(limit),
      Complaint.countDocuments(filter),
    ]);

    const complaints = (Array.isArray(rows) ? rows : []).map((doc) => {
      const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
      const supporters = Array.isArray(obj.supporters) ? obj.supporters : [];
      const supportedByCurrentUser = supporters.some(
        (supId) => String(supId) === String(citizenId)
      );
      return {
        _id: obj._id,
        category: obj.category || 'General Civic',
        description: obj.description,
        imageUrl: obj.imageUrl || null,
        status: obj.status || 'Reported',
        priorityLevel: obj.priorityLevel || 'Medium',
        priorityScore: typeof obj.priorityScore === 'number' ? obj.priorityScore : 0,
        department: obj.department || 'General Municipal Department',
        ward: obj.ward || 'Unassigned',
        zone: obj.zone || 'Unassigned',
        locationLabel: routingService.formatCommunityLocation(obj),
        supportCount: typeof obj.supportCount === 'number' ? obj.supportCount : 0,
        duplicateCheck: obj.duplicateCheck
          ? {
            isDuplicate: Boolean(obj.duplicateCheck.isDuplicate),
            duplicateOf: obj.duplicateCheck.duplicateOf || null,
          }
          : { isDuplicate: false, duplicateOf: null },
        createdAt: obj.createdAt,
        supportedByCurrentUser,
      };
    });

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      complaints,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while retrieving community complaints',
    });
  }
};

/**
 * Allow an authenticated citizen to withdraw their own complaint in early stages
 * (Reported or Verified) while preserving the original complaint record.
 * Access: Private (Citizen only, owner only)
 */
const withdrawComplaint = async (req, res) => {
  try {
    const citizenId = req.user && req.user.userId;
    if (!citizenId) {
      return res.status(401).json({
        message: 'Not authorized, citizen identification missing',
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    const rawReason = req.body && req.body.reason;
    if (rawReason !== undefined && typeof rawReason !== 'string') {
      return res.status(400).json({
        message: 'Withdrawal reason must be a string',
      });
    }
    const trimmedReason = typeof rawReason === 'string' ? rawReason.trim() : '';
    if (trimmedReason.length > 500) {
      return res.status(400).json({
        message: 'Withdrawal reason must be 500 characters or fewer',
      });
    }

    const complaint = await Complaint.findById(id);
    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    if (!complaint.citizen || String(complaint.citizen) !== String(citizenId)) {
      return res.status(403).json({
        message: 'Forbidden: you can only withdraw your own complaints',
      });
    }

    if (!WITHDRAWABLE_STATUSES.includes(complaint.status)) {
      return res.status(409).json({
        message:
          'Complaint cannot be withdrawn after it has been assigned, started, resolved, or already withdrawn',
      });
    }

    complaint.status = 'Withdrawn';
    complaint.withdrawnBy = citizenId;
    complaint.withdrawnAt = new Date();
    if (trimmedReason) {
      complaint.withdrawalReason = trimmedReason;
    }

    const updatedComplaint = await complaint.save();
    return res.status(200).json(updatedComplaint);
  } catch {
    return res.status(500).json({
      message: 'An error occurred while withdrawing the complaint',
    });
  }
};

/**
 * Pre-submission Google Street View availability check for citizens.
 * Access: Private (Citizen only)
 */
const precheckStreetViewForCitizen = async (req, res) => {
  try {
    const lat = parseCoordinate(req.query?.latitude);
    const lng = parseCoordinate(req.query?.longitude);

    if (!streetViewService.isValidCoordinates(lat, lng)) {
      return res.status(400).json({
        message: 'Valid latitude and longitude coordinates are required',
      });
    }

    const [svResult, areaName] = await Promise.all([
      streetViewService.checkStreetViewAvailability(lat, lng),
      routingService.resolveAreaName(lat, lng).catch(() => null),
    ]);

    return res.status(200).json({
      status: svResult.status,
      available: svResult.available,
      imageryDate: svResult.imageryDate || null,
      panoId: svResult.panoId || null,
      distanceMeters:
        typeof svResult.distanceMeters === 'number' ? svResult.distanceMeters : null,
      referenceUrl: svResult.referenceUrl || null,
      previewImageProxyUrl: svResult.available
        ? `/api/complaints/precheck/street-view/image?latitude=${encodeURIComponent(
          lat
        )}&longitude=${encodeURIComponent(lng)}${svResult.panoId ? `&pano=${encodeURIComponent(svResult.panoId)}` : ''
        }`
        : null,
      areaName: areaName || null,
      note: svResult.note,
      error: svResult.error || null,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while checking Street View availability',
    });
  }
};

/**
 * Pre-submission Street View Static image proxy for citizens.
 * Keeps GOOGLE_MAPS_API_KEY strictly on the server.
 * Access: Private (Citizen only)
 */
const getPrecheckStreetViewImage = async (req, res) => {
  try {
    const lat = parseCoordinate(req.query?.latitude);
    const lng = parseCoordinate(req.query?.longitude);

    if (!streetViewService.isValidCoordinates(lat, lng)) {
      return res.status(400).json({
        message: 'Valid latitude and longitude coordinates are required',
      });
    }

    const panoId =
      typeof req.query?.pano === 'string' && req.query.pano.trim() ? req.query.pano.trim() : undefined;
    const imgResult = await streetViewService.fetchStreetViewImageBuffer(lat, lng, { panoId });
    if (!imgResult.ok) {
      return res.status(imgResult.statusCode || 502).json({
        message: imgResult.error || 'Street View image unavailable',
      });
    }

    res.set('Content-Type', imgResult.contentType || 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=300');
    return res.status(200).send(imgResult.buffer);
  } catch {
    return res.status(500).json({
      message: 'An error occurred while retrieving Street View image',
    });
  }
};

/**
 * Pre-submission duplicate check within 100 metres of active complaints.
 * Excludes Withdrawn and Resolved complaints and omits private citizen fields.
 * Access: Private (Citizen only)
 */
const precheckDuplicatesForCitizen = async (req, res) => {
  try {
    const lat = parseCoordinate(req.body?.latitude);
    const lng = parseCoordinate(req.body?.longitude);
    const rawCategory = req.body?.category;
    const trimmedCategory =
      typeof rawCategory === 'string' && rawCategory.trim() ? rawCategory.trim() : undefined;

    if (!streetViewService.isValidCoordinates(lat, lng)) {
      return res.status(400).json({
        message: 'Valid latitude and longitude coordinates are required',
      });
    }

    const duplicateQuery = {
      status: { $in: ACTIVE_STATUSES },
      location: {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [lng, lat],
          },
          $maxDistance: DUPLICATE_RADIUS_METERS,
        },
      },
    };

    if (trimmedCategory) {
      duplicateQuery.category = trimmedCategory;
    }

    const rows = await Complaint.find(duplicateQuery).select(
      '_id category status description location areaName ward zone createdAt'
    );

    const matches = formatPublicDuplicateMatches(rows, lat, lng);
    const hasDuplicates = matches.length > 0;

    return res.status(200).json({
      hasDuplicates,
      message: hasDuplicates
        ? 'A similar complaint may already have been reported nearby.'
        : 'No similar active complaint was found nearby. You can continue.',
      matches,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while checking for nearby duplicate complaints',
    });
  }
};

const submitComplaintFeedback = async (req, res) => {
  try {
    const citizenId = req.user && req.user.userId;
    if (!citizenId) {
      return res.status(401).json({
        message: 'Not authorized, citizen identification missing',
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    const rawRating = req.body && req.body.rating;
    const rating = typeof rawRating === 'number' ? rawRating : Number(rawRating);
    if (
      typeof rawRating === 'boolean' ||
      rawRating === null ||
      rawRating === '' ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return res.status(400).json({
        message: 'Rating must be an integer between 1 and 5',
      });
    }

    const rawComment = req.body && req.body.comment;
    if (rawComment !== undefined && rawComment !== null && typeof rawComment !== 'string') {
      return res.status(400).json({
        message: 'Feedback comment must be a string',
      });
    }
    const trimmedComment = typeof rawComment === 'string' ? rawComment.trim() : '';
    if (trimmedComment.length > 500) {
      return res.status(400).json({
        message: 'Feedback comment must be 500 characters or fewer',
      });
    }

    const complaint = await Complaint.findById(id);
    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found',
      });
    }

    if (!complaint.citizen || String(complaint.citizen) !== String(citizenId)) {
      return res.status(403).json({
        message: 'Forbidden: you can only submit feedback for your own complaints',
      });
    }

    if (complaint.status !== 'Resolved') {
      return res.status(409).json({
        message: 'Feedback can only be submitted for resolved complaints',
      });
    }

    if (complaint.feedback && typeof complaint.feedback.rating === 'number') {
      return res.status(409).json({
        message: 'Feedback has already been submitted for this complaint',
      });
    }

    complaint.feedback = {
      rating,
      comment: trimmedComment || undefined,
      submittedBy: citizenId,
      submittedAt: new Date(),
    };

    const updatedComplaint = await complaint.save();

    return res.status(200).json({
      message: 'Thank you for your feedback!',
      complaintId: updatedComplaint._id,
      feedback: updatedComplaint.feedback,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while submitting feedback',
    });
  }
};

module.exports = {
  createComplaint,
  getMyComplaints,
  getCommunityComplaints,
  getComplaintById,
  getOfficerComplaints,
  verifyComplaint,
  assignComplaint,
  startComplaint,
  resolveComplaint,
  withdrawComplaint,
  supportComplaint,
  checkComplaintStreetView,
  getComplaintStreetViewImage,
  precheckStreetViewForCitizen,
  getPrecheckStreetViewImage,
  precheckDuplicatesForCitizen,
  submitComplaintFeedback,
};



