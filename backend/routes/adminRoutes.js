const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { getAdminAnalytics, getAdminComplaints } = require('../controllers/adminController');

const router = express.Router();

router.use(protect, authorize('admin'));

router.get('/analytics', getAdminAnalytics);
router.get('/complaints', getAdminComplaints);

module.exports = router;
