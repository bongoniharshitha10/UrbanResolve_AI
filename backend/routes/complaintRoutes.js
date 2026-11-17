const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const {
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
} = require('../controllers/complaintController');

const router = express.Router();

router.post('/', protect, authorize('citizen'), createComplaint);
router.get('/', protect, authorize('citizen'), getMyComplaints);
router.get('/officer/queue', protect, authorize('officer'), getOfficerComplaints);
router.get('/officer/field-staff', protect, authorize('officer'), getFieldStaffList);
router.get('/field-staff/queue', protect, authorize('field_staff'), getFieldStaffComplaints);
router.post('/:id/verify', protect, authorize('officer'), verifyComplaint);
router.post('/:id/assign', protect, authorize('officer'), assignComplaint);
router.post('/:id/start', protect, authorize('field_staff'), startComplaint);
router.post('/:id/resolve', protect, authorize('field_staff'), resolveComplaint);
router.get('/:id', protect, authorize('citizen', 'officer', 'field_staff'), getComplaintById);

module.exports = router;


