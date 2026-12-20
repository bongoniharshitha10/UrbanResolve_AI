const Complaint = require('../models/Complaint');

const ALLOWED_STATUSES = ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved'];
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

    return res.status(200).json({
      summary: {
        totalComplaints: rawOverview.totalComplaints || 0,
        pendingComplaints: reported + verified + assigned,
        reportedComplaints: reported,
        verifiedComplaints: verified,
        assignedComplaints: assigned,
        inProgressComplaints: inProgress,
        resolvedComplaints: resolved,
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
          '_id description category severity status department ward zone priorityScore priorityLevel supportCount duplicateCheck aiDetection aiSeverity locationVerification assignedTeamName createdAt resolvedAt'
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

module.exports = {
  getAdminAnalytics,
  getAdminComplaints,
};
