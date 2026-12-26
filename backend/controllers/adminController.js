const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const User = require('../models/User');
const Department = require('../models/Department');
const { CATEGORY_TO_DEPARTMENT } = require('../services/routingService');

const ALLOWED_STATUSES = ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved', 'Withdrawn'];
const ALLOWED_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const ALLOWED_SORTS = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  priority: { priorityScore: -1, createdAt: 1 },
};

const toBucketList = (rows = []) =>
  rows.map((r) => ({
    label: r._id || 'Unassigned',
    count: r.count || 0,
  }));

/**
 * Compute city-wide complaint analytics for authenticated admins using MongoDB aggregation.
 * Handles empty collections and legacy documents missing newer fields safely.
 * Access: Private (Admin only)
 */
const getAdminAnalytics = async (req, res) => {
  try {
    const [result] = await Complaint.aggregate([
      {
        $facet: {
          overview: [
            {
              $group: {
                _id: null,
                totalComplaints: { $sum: 1 },
                reportedComplaints: {
                  $sum: { $cond: [{ $eq: [{ $ifNull: ['$status', 'Reported'] }, 'Reported'] }, 1, 0] },
                },
                verifiedComplaints: {
                  $sum: { $cond: [{ $eq: ['$status', 'Verified'] }, 1, 0] },
                },
                assignedComplaints: {
                  $sum: { $cond: [{ $eq: ['$status', 'Assigned'] }, 1, 0] },
                },
                inProgressComplaints: {
                  $sum: { $cond: [{ $eq: ['$status', 'In Progress'] }, 1, 0] },
                },
                resolvedComplaints: {
                  $sum: { $cond: [{ $eq: ['$status', 'Resolved'] }, 1, 0] },
                },
                withdrawnComplaints: {
                  $sum: { $cond: [{ $eq: ['$status', 'Withdrawn'] }, 1, 0] },
                },
                duplicateFlaggedComplaints: {
                  $sum: { $cond: [{ $eq: ['$duplicateCheck.isDuplicate', true] }, 1, 0] },
                },
                totalSupportCount: {
                  $sum: { $ifNull: ['$supportCount', 0] },
                },
              },
            },
          ],
          resolutionTime: [
            {
              $match: {
                status: 'Resolved',
                resolvedAt: { $type: 'date' },
                createdAt: { $type: 'date' },
              },
            },
            {
              $project: {
                durationHours: {
                  $divide: [{ $subtract: ['$resolvedAt', '$createdAt'] }, 1000 * 60 * 60],
                },
              },
            },
            {
              $match: { durationHours: { $gte: 0 } },
            },
            {
              $group: {
                _id: null,
                avgHours: { $avg: '$durationHours' },
                resolvedWithTimingCount: { $sum: 1 },
              },
            },
          ],
          byStatus: [
            { $group: { _id: { $ifNull: ['$status', 'Reported'] }, count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
          ],
          byDepartment: [
            { $group: { _id: { $ifNull: ['$department', 'Unassigned'] }, count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
          ],
          byPriority: [
            { $group: { _id: { $ifNull: ['$priorityLevel', 'Unassigned'] }, count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
          ],
          byCategory: [
            { $group: { _id: { $ifNull: ['$category', 'Uncategorized'] }, count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
          ],
          byWard: [
            { $group: { _id: { $ifNull: ['$ward', 'Unassigned'] }, count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
          ],
          byZone: [
            { $group: { _id: { $ifNull: ['$zone', 'Unassigned'] }, count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } },
          ],
        },
      },
    ]);

    const rawOverview = result?.overview?.[0] || {};
    const rawRes = result?.resolutionTime?.[0] || null;

    const reported = rawOverview.reportedComplaints || 0;
    const verified = rawOverview.verifiedComplaints || 0;
    const assigned = rawOverview.assignedComplaints || 0;
    const inProgress = rawOverview.inProgressComplaints || 0;
    const resolved = rawOverview.resolvedComplaints || 0;
    const withdrawn = rawOverview.withdrawnComplaints || 0;

    return res.status(200).json({
      summary: {
        totalComplaints: rawOverview.totalComplaints || 0,
        pendingComplaints: reported + verified + assigned,
        reportedComplaints: reported,
        verifiedComplaints: verified,
        assignedComplaints: assigned,
        inProgressComplaints: inProgress,
        resolvedComplaints: resolved,
        withdrawnComplaints: withdrawn,
        duplicateFlaggedComplaints: rawOverview.duplicateFlaggedComplaints || 0,
        totalSupportCount: rawOverview.totalSupportCount || 0,
        averageResolutionHours:
          rawRes && typeof rawRes.avgHours === 'number'
            ? Math.round(rawRes.avgHours * 10) / 10
            : null,
      },
      breakdowns: {
        byStatus: toBucketList(result?.byStatus),
        byDepartment: toBucketList(result?.byDepartment),
        byPriority: toBucketList(result?.byPriority),
        byCategory: toBucketList(result?.byCategory),
        byWard: toBucketList(result?.byWard),
        byZone: toBucketList(result?.byZone),
      },
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while generating admin analytics',
    });
  }
};

/**
 * Paginated, filterable complaint monitoring list for administrators.
 * Does not mutate complaint statuses or expose sensitive user credentials.
 * Access: Private (Admin only)
 */
const getAdminComplaints = async (req, res) => {
  try {
    const {
      page: rawPage = '1',
      limit: rawLimit = '10',
      status,
      department,
      ward,
      zone,
      priorityLevel,
      category,
      isDuplicate,
      startDate,
      endDate,
      sort = 'newest',
    } = req.query || {};

    const page = Number(rawPage);
    const limit = Number(rawLimit);
    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({ message: 'Page must be a positive integer' });
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ message: 'Limit must be an integer between 1 and 100' });
    }

    if (!Object.prototype.hasOwnProperty.call(ALLOWED_SORTS, sort)) {
      return res.status(400).json({
        message: `Invalid sort option. Allowed: ${Object.keys(ALLOWED_SORTS).join(', ')}`,
      });
    }

    const filter = {};

    if (status) {
      if (!ALLOWED_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter' });
      }
      filter.status = status;
    }

    if (priorityLevel) {
      if (!ALLOWED_PRIORITIES.includes(priorityLevel)) {
        return res.status(400).json({ message: 'Invalid priorityLevel filter' });
      }
      filter.priorityLevel = priorityLevel;
    }

    if (typeof department === 'string' && department.trim()) {
      filter.department = department.trim();
    }
    if (typeof ward === 'string' && ward.trim()) {
      filter.ward = ward.trim();
    }
    if (typeof zone === 'string' && zone.trim()) {
      filter.zone = zone.trim();
    }
    if (typeof category === 'string' && category.trim()) {
      filter.category = category.trim();
    }

    if (isDuplicate !== undefined && isDuplicate !== '') {
      if (isDuplicate === 'true' || isDuplicate === true) {
        filter['duplicateCheck.isDuplicate'] = true;
      } else if (isDuplicate === 'false' || isDuplicate === false) {
        filter['duplicateCheck.isDuplicate'] = { $ne: true };
      } else {
        return res.status(400).json({ message: 'isDuplicate must be true or false' });
      }
    }

    if (startDate || endDate) {
      const dateQuery = {};
      if (startDate) {
        const parsedStart = new Date(startDate);
        if (Number.isNaN(parsedStart.getTime())) {
          return res.status(400).json({ message: 'Invalid startDate format' });
        }
        dateQuery.$gte = parsedStart;
      }
      if (endDate) {
        const parsedEnd = new Date(endDate);
        if (Number.isNaN(parsedEnd.getTime())) {
          return res.status(400).json({ message: 'Invalid endDate format' });
        }
        // If YYYY-MM-DD date-only string, include full end day
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(endDate).trim())) {
          parsedEnd.setUTCHours(23, 59, 59, 999);
        }
        dateQuery.$lte = parsedEnd;
      }
      if (dateQuery.$gte && dateQuery.$lte && dateQuery.$gte > dateQuery.$lte) {
        return res.status(400).json({ message: 'startDate cannot be after endDate' });
      }
      filter.createdAt = dateQuery;
    }

    const skip = (page - 1) * limit;
    const sortSpec = ALLOWED_SORTS[sort];

    const [complaints, total] = await Promise.all([
      Complaint.find(filter)
        .select(
          '_id description category severity status department ward zone priorityScore priorityLevel supportCount duplicateCheck aiDetection aiSeverity aiAnalysisStatus locationVerification assignedTeamName feedback.rating feedback.comment feedback.submittedAt createdAt resolvedAt'
        )
        .sort(sortSpec)
        .skip(skip)
        .limit(limit),
      Complaint.countDocuments(filter),
    ]);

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
      message: 'An error occurred while retrieving admin complaints',
    });
  }
};

const hasValidMapCoordinates = (coords) => {
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return (
    typeof lng === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
};

const formatMapAreaLabel = (doc) => {
  const area = typeof doc.areaName === 'string' ? doc.areaName.trim() : '';
  if (area && area !== 'Unassigned') return area;
  const ward = typeof doc.ward === 'string' ? doc.ward.trim() : '';
  const zone = typeof doc.zone === 'string' ? doc.zone.trim() : '';
  const hasWard = Boolean(ward && ward !== 'Unassigned');
  const hasZone = Boolean(zone && zone !== 'Unassigned');
  if (hasWard && hasZone) return `${ward}, ${zone}`;
  if (hasWard) return ward;
  if (hasZone) return zone;
  return 'Location unavailable';
};

/**
 * Retrieve filtered complaint markers with valid coordinates for the Admin Map.
 * Excludes records without valid coordinates and omits all private citizen data.
 * Access: Private (Admin only)
 */
const getAdminComplaintMap = async (req, res) => {
  try {
    const { status, category, department, startDate, endDate, limit: rawLimit = '500' } =
      req.query || {};

    const limit = Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      return res.status(400).json({ message: 'Limit must be an integer between 1 and 1000' });
    }

    const filter = {
      'location.coordinates.0': { $type: 'number' },
      'location.coordinates.1': { $type: 'number' },
    };

    if (status) {
      if (!ALLOWED_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter' });
      }
      filter.status = status;
    }

    if (typeof category === 'string' && category.trim()) {
      filter.category = category.trim();
    }

    if (typeof department === 'string' && department.trim()) {
      filter.department = department.trim();
    }

    if (startDate || endDate) {
      const dateQuery = {};
      if (startDate) {
        const parsedStart = new Date(startDate);
        if (Number.isNaN(parsedStart.getTime())) {
          return res.status(400).json({ message: 'Invalid startDate format' });
        }
        dateQuery.$gte = parsedStart;
      }
      if (endDate) {
        const parsedEnd = new Date(endDate);
        if (Number.isNaN(parsedEnd.getTime())) {
          return res.status(400).json({ message: 'Invalid endDate format' });
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(endDate).trim())) {
          parsedEnd.setUTCHours(23, 59, 59, 999);
        }
        dateQuery.$lte = parsedEnd;
      }
      if (dateQuery.$gte && dateQuery.$lte && dateQuery.$gte > dateQuery.$lte) {
        return res.status(400).json({ message: 'startDate cannot be after endDate' });
      }
      filter.createdAt = dateQuery;
    }

    const [rows, totalMatching] = await Promise.all([
      Complaint.find(filter)
        .select(
          '_id category aiDetection.primaryIssue areaName ward zone department status priorityLevel priorityScore location createdAt'
        )
        .sort({ createdAt: -1 })
        .limit(limit),
      Complaint.countDocuments(filter),
    ]);

    const markers = (Array.isArray(rows) ? rows : [])
      .map((doc) => (typeof doc.toObject === 'function' ? doc.toObject() : doc))
      .filter((doc) => hasValidMapCoordinates(doc.location?.coordinates))
      .map((doc) => ({
        _id: doc._id,
        ticketCode: `#${String(doc._id).slice(-6)}`,
        category: doc.category || doc.aiDetection?.primaryIssue || 'Civic Issue',
        detectedIssue: doc.aiDetection?.primaryIssue || null,
        areaLabel: formatMapAreaLabel(doc),
        department: doc.department || 'General Municipal Department',
        status: doc.status || 'Reported',
        priorityLevel: doc.priorityLevel || 'Medium',
        priorityScore: typeof doc.priorityScore === 'number' ? doc.priorityScore : null,
        coordinates: {
          lat: doc.location.coordinates[1],
          lng: doc.location.coordinates[0],
        },
        createdAt: doc.createdAt,
      }));

    return res.status(200).json({
      markers,
      total: markers.length,
      totalMatching,
      truncated: totalMatching > limit,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while retrieving complaint map markers',
    });
  }
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sanitizeUser = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    _id: obj._id,
    name: obj.name,
    email: obj.email,
    role: obj.role,
    phone: obj.phone || null,
    isActive: obj.isActive !== false,
    isEmailVerified: obj.isEmailVerified !== false,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

const buildDefaultDepartments = () => {
  const byDept = new Map();
  for (const [cat, deptName] of Object.entries(CATEGORY_TO_DEPARTMENT)) {
    if (!byDept.has(deptName)) {
      byDept.set(deptName, []);
    }
    byDept.get(deptName).push(cat);
  }
  return Array.from(byDept.entries()).map(([name, categories]) => ({
    name,
    description: `Handles ${categories.join(', ')} civic complaints.`,
    categories,
    isActive: true,
  }));
};

/**
 * List users (citizens, officers, admins) with search, role, and active filters.
 * Never exposes password hashes or OTP fields.
 * Access: Private (Admin only)
 */
const getAdminUsers = async (req, res) => {
  try {
    const {
      q = '',
      role = '',
      isActive = '',
      page: rawPage = '1',
      limit: rawLimit = '20',
    } = req.query || {};

    const page = Number(rawPage);
    const limit = Number(rawLimit);
    if (!Number.isInteger(page) || page < 1) {
      return res.status(400).json({ message: 'Page must be a positive integer' });
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ message: 'Limit must be an integer between 1 and 100' });
    }

    const filter = {};
    if (role) {
      if (!['citizen', 'officer', 'admin'].includes(role)) {
        return res.status(400).json({ message: 'Invalid role filter' });
      }
      filter.role = role;
    }

    if (isActive !== undefined && isActive !== '') {
      if (isActive === 'true' || isActive === true) {
        filter.isActive = { $ne: false };
      } else if (isActive === 'false' || isActive === false) {
        filter.isActive = false;
      } else {
        return res.status(400).json({ message: 'isActive must be true or false' });
      }
    }

    if (typeof q === 'string' && q.trim()) {
      const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      User.find(filter)
        .select('_id name email role phone isActive isEmailVerified createdAt updatedAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      User.countDocuments(filter),
    ]);

    const users = (Array.isArray(rows) ? rows : []).map(sanitizeUser);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      users,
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
      message: 'An error occurred while retrieving users',
    });
  }
};

/**
 * Activate or deactivate a user account.
 * Prevents admins from deactivating their own account or the last active admin.
 * Access: Private (Admin only)
 */
const updateUserActiveStatus = async (req, res) => {
  try {
    const adminId = req.user && req.user.userId;
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID format' });
    }

    const { isActive } = req.body || {};
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive must be a boolean' });
    }

    if (String(id) === String(adminId) && isActive === false) {
      return res.status(400).json({
        message: 'You cannot deactivate your own administrator account',
      });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.role === 'admin' && isActive === false) {
      const otherActiveAdmins = await User.countDocuments({
        _id: { $ne: user._id },
        role: 'admin',
        isActive: { $ne: false },
      });
      if (otherActiveAdmins === 0) {
        return res.status(409).json({
          message: 'Cannot deactivate the last active administrator account',
        });
      }
    }

    user.isActive = isActive;
    await user.save();

    return res.status(200).json({
      message: `Account ${isActive ? 'activated' : 'deactivated'} successfully`,
      user: sanitizeUser(user),
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while updating account status',
    });
  }
};

/**
 * List municipal officers with complaint workload and assignment counts.
 * Access: Private (Admin only)
 */
const getAdminOfficers = async (req, res) => {
  try {
    const officers = await User.find({ role: 'officer' })
      .select('_id name email role phone isActive isEmailVerified createdAt updatedAt')
      .sort({ createdAt: -1 });

    const officerList = Array.isArray(officers) ? officers.map(sanitizeUser) : [];
    const workloadMap = new Map();

    if (typeof Complaint.aggregate === 'function' && officerList.length > 0) {
      try {
        const agg = await Complaint.aggregate([
          {
            $match: {
              $or: [
                { assignedTo: { $ne: null } },
                { verifiedBy: { $ne: null } },
                { resolvedBy: { $ne: null } },
              ],
            },
          },
          {
            $project: {
              status: 1,
              officerRef: { $ifNull: ['$assignedTo', '$verifiedBy'] },
            },
          },
          {
            $group: {
              _id: '$officerRef',
              totalAssigned: { $sum: 1 },
              activeAssigned: {
                $sum: {
                  $cond: [{ $in: ['$status', ['Verified', 'Assigned', 'In Progress']] }, 1, 0],
                },
              },
              resolvedCount: {
                $sum: { $cond: [{ $eq: ['$status', 'Resolved'] }, 1, 0] },
              },
            },
          },
        ]);
        for (const row of Array.isArray(agg) ? agg : []) {
          if (row && row._id) {
            workloadMap.set(String(row._id), {
              totalAssigned: row.totalAssigned || 0,
              activeAssigned: row.activeAssigned || 0,
              resolvedCount: row.resolvedCount || 0,
            });
          }
        }
      } catch {
        // Keep zero workload fallback if aggregate is unavailable
      }
    }

    const enriched = officerList.map((o) => ({
      ...o,
      workload: workloadMap.get(String(o._id)) || {
        totalAssigned: 0,
        activeAssigned: 0,
        resolvedCount: 0,
      },
    }));

    return res.status(200).json({ officers: enriched });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while retrieving officers',
    });
  }
};

/**
 * Provision a new municipal officer account securely.
 * Never returns password hashes.
 * Access: Private (Admin only)
 */
const createAdminOfficer = async (req, res) => {
  try {
    const rawName = req.body?.name;
    const rawEmail = req.body?.email;
    const rawPassword = req.body?.password;
    const rawPhone = req.body?.phone;

    if (
      typeof rawName !== 'string' ||
      !rawName.trim() ||
      typeof rawEmail !== 'string' ||
      !rawEmail.trim() ||
      typeof rawPassword !== 'string'
    ) {
      return res.status(400).json({
        message: 'Name, email, and password are required',
      });
    }

    const email = rawEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: 'Please provide a valid email address' });
    }
    if (rawPassword.length < 6) {
      return res.status(400).json({
        message: 'Password must be at least 6 characters long',
      });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({
        message: 'An account with this email already exists',
      });
    }

    const officer = new User({
      name: rawName.trim(),
      email,
      password: rawPassword,
      role: 'officer',
      phone: typeof rawPhone === 'string' && rawPhone.trim() ? rawPhone.trim() : undefined,
      isActive: true,
      isEmailVerified: true,
    });

    await officer.save();

    return res.status(201).json({
      message: 'Officer account created successfully',
      officer: sanitizeUser(officer),
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while creating the officer account',
    });
  }
};

/**
 * Edit permitted officer profile fields (name, phone, isActive).
 * Prevents role changes / privilege escalation.
 * Access: Private (Admin only)
 */
const updateAdminOfficer = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid officer ID format' });
    }

    if (req.body && req.body.role !== undefined && req.body.role !== 'officer') {
      return res.status(403).json({
        message: 'Role changes are not permitted through officer management',
      });
    }

    const officer = await User.findById(id);
    if (!officer || officer.role !== 'officer') {
      return res.status(404).json({ message: 'Officer account not found' });
    }

    const { name, phone, isActive } = req.body || {};
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ message: 'Officer name cannot be empty' });
      }
      officer.name = name.trim();
    }
    if (phone !== undefined) {
      if (phone !== null && typeof phone !== 'string') {
        return res.status(400).json({ message: 'Phone must be a string' });
      }
      officer.phone = typeof phone === 'string' && phone.trim() ? phone.trim() : undefined;
    }
    if (isActive !== undefined) {
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({ message: 'isActive must be a boolean' });
      }
      officer.isActive = isActive;
    }

    await officer.save();

    return res.status(200).json({
      message: 'Officer account updated successfully',
      officer: sanitizeUser(officer),
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while updating the officer account',
    });
  }
};

/**
 * List municipal departments (auto-seeding default routing departments if empty).
 * Access: Private (Admin only)
 */
const getAdminDepartments = async (req, res) => {
  try {
    let departments = await Department.find().sort({ name: 1 });
    if (
      Array.isArray(departments) &&
      departments.length === 0 &&
      mongoose.connection.readyState === 1 &&
      typeof Department.insertMany === 'function'
    ) {
      departments = await Department.insertMany(buildDefaultDepartments());
    }
    return res.status(200).json({ departments });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while retrieving departments',
    });
  }
};

/**
 * Create a new municipal department.
 * Access: Private (Admin only)
 */
const createAdminDepartment = async (req, res) => {
  try {
    const rawName = req.body?.name;
    const rawDescription = req.body?.description;
    const rawCategories = req.body?.categories;
    const rawIsActive = req.body?.isActive;

    if (typeof rawName !== 'string' || !rawName.trim()) {
      return res.status(400).json({ message: 'Department name is required' });
    }
    const name = rawName.trim();

    const existing = await Department.findOne({ name });
    if (existing) {
      return res.status(409).json({ message: 'A department with this name already exists' });
    }

    const categories = Array.isArray(rawCategories)
      ? rawCategories
        .filter((c) => typeof c === 'string' && c.trim())
        .map((c) => c.trim())
      : [];

    const department = new Department({
      name,
      description: typeof rawDescription === 'string' ? rawDescription.trim() : '',
      categories,
      isActive: typeof rawIsActive === 'boolean' ? rawIsActive : true,
    });

    await department.save();

    return res.status(201).json({
      message: 'Department created successfully',
      department,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while creating the department',
    });
  }
};

/**
 * Update a municipal department's details, categories, or active status.
 * Access: Private (Admin only)
 */
const updateAdminDepartment = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid department ID format' });
    }

    const department = await Department.findById(id);
    if (!department) {
      return res.status(404).json({ message: 'Department not found' });
    }

    const { name, description, categories, isActive } = req.body || {};
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ message: 'Department name cannot be empty' });
      }
      department.name = name.trim();
    }
    if (description !== undefined) {
      if (typeof description !== 'string') {
        return res.status(400).json({ message: 'Description must be a string' });
      }
      department.description = description.trim();
    }
    if (categories !== undefined) {
      if (!Array.isArray(categories)) {
        return res.status(400).json({ message: 'Categories must be an array of strings' });
      }
      department.categories = categories
        .filter((c) => typeof c === 'string' && c.trim())
        .map((c) => c.trim());
    }
    if (isActive !== undefined) {
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({ message: 'isActive must be a boolean' });
      }
      department.isActive = isActive;
    }

    await department.save();

    return res.status(200).json({
      message: 'Department updated successfully',
      department,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while updating the department',
    });
  }
};

/**
 * Delete a municipal department.
 * Access: Private (Admin only)
 */
const deleteAdminDepartment = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid department ID format' });
    }

    const deleted = await Department.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ message: 'Department not found' });
    }

    return res.status(200).json({
      message: 'Department deleted successfully',
      departmentId: deleted._id,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while deleting the department',
    });
  }
};

/**
 * Reassign a complaint to an active officer and/or municipal field team.
 * Preserves existing complaint lifecycle status and history.
 * Access: Private (Admin only)
 */
const reassignAdminComplaint = async (req, res) => {
  try {
    const adminId = req.user && req.user.userId;
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid complaint ID format' });
    }

    const { officerId, assignedTeamName, assignedTeamId, department } = req.body || {};
    const hasOfficerId = typeof officerId === 'string' && officerId.trim() !== '';
    const hasTeamName = typeof assignedTeamName === 'string' && assignedTeamName.trim() !== '';

    if (!hasOfficerId && !hasTeamName) {
      return res.status(400).json({
        message: 'Please provide an active officerId or an assignedTeamName',
      });
    }

    const complaint = await Complaint.findById(id);
    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }

    if (complaint.status === 'Resolved' || complaint.status === 'Withdrawn') {
      return res.status(409).json({
        message: 'Cannot reassign a Resolved or Withdrawn complaint',
      });
    }

    if (hasOfficerId) {
      if (!mongoose.Types.ObjectId.isValid(officerId.trim())) {
        return res.status(400).json({ message: 'Invalid officerId format' });
      }
      const officer = await User.findById(officerId.trim());
      if (!officer || officer.role !== 'officer') {
        return res.status(404).json({ message: 'Selected officer account not found' });
      }
      if (officer.isActive === false) {
        return res.status(400).json({
          message: 'Cannot reassign complaint to an inactive officer',
        });
      }
      complaint.assignedTo = officer._id;
      if (!hasTeamName && !complaint.assignedTeamName) {
        complaint.assignedTeamName = officer.name;
      }
    }

    if (hasTeamName) {
      complaint.assignedTeamName = assignedTeamName.trim();
    }
    if (typeof assignedTeamId === 'string') {
      complaint.assignedTeamId = assignedTeamId.trim() || undefined;
    }
    if (typeof department === 'string' && department.trim()) {
      complaint.department = department.trim();
    }

    complaint.assignedBy = adminId;
    complaint.assignedAt = new Date();

    const updated = await complaint.save();

    return res.status(200).json({
      message: 'Complaint reassigned successfully',
      complaint: updated,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred while reassigning the complaint',
    });
  }
};

module.exports = {
  getAdminAnalytics,
  getAdminComplaints,
  getAdminComplaintMap,
  getAdminUsers,
  updateUserActiveStatus,
  getAdminOfficers,
  createAdminOfficer,
  updateAdminOfficer,
  getAdminDepartments,
  createAdminDepartment,
  updateAdminDepartment,
  deleteAdminDepartment,
  reassignAdminComplaint,
};
