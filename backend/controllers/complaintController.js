const Complaint = require('../models/Complaint');

const ALLOWED_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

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

    // Create complaint document with strictly server-controlled fields
    const complaint = new Complaint({
      citizen: citizenId,
      description: description.trim(),
      category: typeof category === 'string' && category.trim() ? category.trim() : undefined,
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

module.exports = {
  createComplaint,
  getMyComplaints,
};
