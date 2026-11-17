const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const User = require('../models/User');

const ALLOWED_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
const DUPLICATE_RADIUS_METERS = 100;
const ACTIVE_STATUSES = ['Reported', 'Verified', 'Assigned', 'In Progress'];

/**
 * Create a new civic complaint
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

    let { description, location, category, severity, imageUrl } = req.body;

    // Validate description
    if (!description || typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({
        message: 'Description is required and cannot be empty',
      });
    }

    // Validate location presence and structure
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

    const [longitude, latitude] = location.coordinates;

    if (
      typeof longitude !== 'number' ||
      Number.isNaN(longitude) ||
      typeof latitude !== 'number' ||
      Number.isNaN(latitude)
    ) {
      return res.status(400).json({
        message: 'Coordinates must contain valid numbers for longitude and latitude',
      });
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

    // Check for potential duplicate complaints within DUPLICATE_RADIUS_METERS before creating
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

    // Create complaint document with strictly server-controlled fields
    const complaint = new Complaint({
      citizen: citizenId,
      description: description.trim(),
      category: trimmedCategory,
      severity: severity || undefined,
      imageUrl: typeof imageUrl === 'string' && imageUrl.trim() ? imageUrl.trim() : undefined,
      location: {
        type: 'Point',
        coordinates: [longitude, latitude],
      },
    });

    const savedComplaint = await complaint.save();

    return res.status(201).json({
      message: 'Complaint created successfully',
      complaint: savedComplaint,
    });
  } catch (error) {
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
 * - Field Staff: Can only retrieve complaints assigned to them
 * - Admin: Access forbidden until admin policy and dashboard are implemented
 * Access: Private (Citizen, Officer, Field Staff)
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
    } else if (user.role === 'officer') {
      query = { _id: id };
    } else if (user.role === 'field_staff') {
      query = { _id: id, assignedTo: user.userId };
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
 * Assign a verified complaint (Verified -> Assigned) to a field staff member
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

    const { assignedTo } = req.body || {};

    // Validate assignedTo existence and MongoDB ObjectId format
    if (!assignedTo || !mongoose.Types.ObjectId.isValid(assignedTo)) {
      return res.status(400).json({
        message: 'Invalid field staff ID',
      });
    }

    // Look up target field staff user
    const fieldStaffUser = await User.findById(assignedTo);
    if (!fieldStaffUser) {
      return res.status(404).json({
        message: 'Field staff not found',
      });
    }

    // Validate that the target user has role 'field_staff'
    if (fieldStaffUser.role !== 'field_staff') {
      return res.status(400).json({
        message: 'User is not a field staff member',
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

    // Update assignment fields
    complaint.status = 'Assigned';
    complaint.assignedTo = fieldStaffUser._id;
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
 * Retrieve complaints assigned to the authenticated field staff member
 * Access: Private (Field Staff only)
 */
const getFieldStaffComplaints = async (req, res) => {
  try {
    const fieldStaffId = req.user && req.user.userId;
    if (!fieldStaffId) {
      return res.status(401).json({
        message: 'Not authorized, field staff identification missing',
      });
    }

    const complaints = await Complaint.find({
      assignedTo: fieldStaffId,
    }).sort({ createdAt: -1 });

    return res.status(200).json(complaints);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while retrieving the field staff complaint queue',
    });
  }
};

/**
 * Start work on an assigned complaint (Assigned -> In Progress) by assigned field staff
 * Access: Private (Field Staff only)
 */
const startComplaint = async (req, res) => {
  try {
    const fieldStaffId = req.user && req.user.userId;
    if (!fieldStaffId) {
      return res.status(401).json({
        message: 'Not authorized, field staff identification missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format before database lookup
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    // Find complaint using BOTH _id and assignedTo to strictly enforce assignment ownership
    const complaint = await Complaint.findOne({
      _id: id,
      assignedTo: fieldStaffId,
    });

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

    const updatedComplaint = await complaint.save();

    return res.status(200).json(updatedComplaint);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while starting the complaint',
    });
  }
};

/**
 * Resolve an in-progress complaint (In Progress -> Resolved) by assigned field staff
 * Access: Private (Field Staff only)
 */
const resolveComplaint = async (req, res) => {
  try {
    const fieldStaffId = req.user && req.user.userId;
    if (!fieldStaffId) {
      return res.status(401).json({
        message: 'Not authorized, field staff identification missing',
      });
    }

    const { id } = req.params;

    // Validate MongoDB ObjectId format before database lookup
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID format',
      });
    }

    // Find complaint using BOTH _id and assignedTo to strictly enforce assignment ownership
    const complaint = await Complaint.findOne({
      _id: id,
      assignedTo: fieldStaffId,
    });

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
      complaint.resolvedImageUrl = resolvedImageUrl.trim();
    }

    // Server-controlled transition to Resolved
    complaint.status = 'Resolved';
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
 * Retrieve eligible field staff users for assignment
 * Access: Private (Officer only)
 */
const getFieldStaffList = async (req, res) => {
  try {
    const officerId = req.user && req.user.userId;
    if (!officerId) {
      return res.status(401).json({
        message: 'Not authorized, officer identification missing',
      });
    }

    const fieldStaff = await User.find({ role: 'field_staff' })
      .select('_id name email phone createdAt')
      .sort({ name: 1 });

    return res.status(200).json(fieldStaff);
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred while retrieving field staff members',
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
  getFieldStaffComplaints,
  startComplaint,
  resolveComplaint,
  getFieldStaffList,
};



