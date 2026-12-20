const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { uploadComplaintPhoto } = require('../middleware/uploadMiddleware');
const {
  createComplaint,
  getMyComplaints,
  getCommunityComplaints,
  getComplaintById,
  getOfficerComplaints,
  verifyComplaint,
  assignComplaint,
  startComplaint,
  resolveComplaint,
  supportComplaint,
  checkComplaintStreetView,
  getComplaintStreetViewImage,
} = require('../controllers/complaintController');

const router = express.Router();

router.post('/', protect, authorize('citizen'), uploadComplaintPhoto, createComplaint);
router.get('/', protect, authorize('citizen'), getMyComplaints);
router.get('/community', protect, authorize('citizen'), getCommunityComplaints);
router.get('/officer/queue', protect, authorize('officer'), getOfficerComplaints);
router.post('/:id/support', protect, authorize('citizen'), supportComplaint);
router.get('/:id/street-view', protect, authorize('officer'), checkComplaintStreetView);
router.get('/:id/street-view/image', protect, authorize('officer'), getComplaintStreetViewImage);
router.post('/:id/verify', protect, authorize('officer'), verifyComplaint);
router.post('/:id/assign', protect, authorize('officer'), assignComplaint);
router.post('/:id/start', protect, authorize('officer'), startComplaint);
router.post('/:id/resolve', protect, authorize('officer'), resolveComplaint);
router.get('/:id', protect, authorize('citizen', 'officer', 'admin'), getComplaintById);

module.exports = router;


