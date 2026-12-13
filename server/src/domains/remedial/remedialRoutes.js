const express = require('express');
const controller = require('./remedialController');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');
const {
  temporalContext,
  requireWritableAcademicPeriod,
} = require('../../shared/middleware/temporalContext');

const router = express.Router();

router.use(authenticate, temporalContext);

router.get('/dashboard', authorize(), controller.getDashboardData);
router.get('/payment-students', authorize('fees.view'), controller.searchPaymentStudents);
router.post('/attendance', authorize('attendance.mark'), requireWritableAcademicPeriod(), controller.markAttendance);
router.post('/payments', authorize('fees.collect'), requireWritableAcademicPeriod(), controller.recordPayment);
router.get('/fee-structures', authorize('fees.view'), controller.listFeeStructures);
router.put('/fee-structures', authorize('fees.collect'), requireWritableAcademicPeriod(), controller.saveFeeStructure);
router.post('/claims', authorize('fees.view'), requireWritableAcademicPeriod(), controller.submitClaim);
router.get('/claims', authorize('fees.view'), controller.listClaims);

module.exports = router;
