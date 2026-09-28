const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const {
  createComplaint,
  getMyComplaints,
  getComplaintById,
  getOfficerComplaints,
} = require('../controllers/complaintController');

const router = express.Router();

router.post('/', protect, authorize('citizen'), createComplaint);
router.get('/', protect, authorize('citizen'), getMyComplaints);
router.get('/officer/queue', protect, authorize('officer'), getOfficerComplaints);
router.get('/:id', protect, authorize('citizen'), getComplaintById);

module.exports = router;
