const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const {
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
} = require('../controllers/adminController');

const router = express.Router();

router.use(protect, authorize('admin'));

router.get('/analytics', getAdminAnalytics);
router.get('/complaints/map', getAdminComplaintMap);
router.get('/complaints', getAdminComplaints);
router.patch('/complaints/:id/reassign', reassignAdminComplaint);

router.get('/users', getAdminUsers);
router.patch('/users/:id/status', updateUserActiveStatus);

router.get('/officers', getAdminOfficers);
router.post('/officers', createAdminOfficer);
router.patch('/officers/:id', updateAdminOfficer);

router.get('/departments', getAdminDepartments);
router.post('/departments', createAdminDepartment);
router.patch('/departments/:id', updateAdminDepartment);
router.delete('/departments/:id', deleteAdminDepartment);

module.exports = router;
