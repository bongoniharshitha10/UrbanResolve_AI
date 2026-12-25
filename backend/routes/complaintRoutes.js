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
  withdrawComplaint,
  supportComplaint,
  checkComplaintStreetView,
  getComplaintStreetViewImage,
  precheckStreetViewForCitizen,
  getPrecheckStreetViewImage,
  precheckDuplicatesForCitizen,
  submitComplaintFeedback,
} = require('../controllers/complaintController');

const router = express.Router();

router.post('/', protect, authorize('citizen'), uploadComplaintPhoto, createComplaint);
router.get('/', protect, authorize('citizen'), getMyComplaints);
router.get('/community', protect, authorize('citizen'), getCommunityComplaints);
router.get('/precheck/street-view', protect, authorize('citizen'), precheckStreetViewForCitizen);
router.get('/precheck/street-view/image', protect, authorize('citizen'), getPrecheckStreetViewImage);
router.post('/precheck/duplicates', protect, authorize('citizen'), precheckDuplicatesForCitizen);
router.get('/officer/queue', protect, authorize('officer'), getOfficerComplaints);
router.post('/:id/support', protect, authorize('citizen'), supportComplaint);
router.post('/:id/withdraw', protect, authorize('citizen'), withdrawComplaint);
router.post('/:id/feedback', protect, authorize('citizen'), submitComplaintFeedback);
router.get('/:id/street-view', protect, authorize('officer'), checkComplaintStreetView);
router.get('/:id/street-view/image', protect, authorize('officer'), getComplaintStreetViewImage);
router.post('/:id/verify', protect, authorize('officer'), verifyComplaint);
router.post('/:id/assign', protect, authorize('officer'), assignComplaint);
router.post('/:id/start', protect, authorize('officer'), startComplaint);
router.post('/:id/resolve', protect, authorize('officer'), resolveComplaint);
router.get('/:id', protect, authorize('citizen', 'officer', 'admin'), getComplaintById);

module.exports = router;


