const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { createComplaint, getMyComplaints } = require('../controllers/complaintController');

const router = express.Router();

router.post('/', protect, authorize('citizen'), createComplaint);
router.get('/', protect, authorize('citizen'), getMyComplaints);

module.exports = router;
