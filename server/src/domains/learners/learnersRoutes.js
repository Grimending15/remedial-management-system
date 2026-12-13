const express = require('express');
const controller = require('./learnersController');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');
const {
  temporalContext,
  requireWritableAcademicPeriod,
} = require('../../shared/middleware/temporalContext');

const router = express.Router();

router.use(authenticate, temporalContext);

router.get('/manage', authorize('learners.manage'), controller.listManageableLearners);
router.post('/', authorize('learners.manage'), requireWritableAcademicPeriod(), controller.createLearner);
router.put('/:studentId', authorize('learners.manage'), requireWritableAcademicPeriod(), controller.updateLearner);
router.delete('/exited-grade-6', authorize('learners.manage'), controller.deleteExitedGrade6);
router.delete('/:studentId', authorize('learners.manage'), requireWritableAcademicPeriod(), controller.deleteLearner);
router.get('/sync-preview', authorize('learners.manage'), controller.getSyncPreview);
router.post('/sync-confirm', authorize('learners.manage'), requireWritableAcademicPeriod(), controller.confirmSyncLearners);
router.get('/', authorize('learners.view'), controller.listLearners);
router.get('/exited-grade-6', authorize('learners.re_enroll'), controller.listExitedGrade6);
router.get('/:studentId/history', authorize('learners.view'), controller.history);
router.post('/:studentId/exit', authorize('learners.exit'), requireWritableAcademicPeriod(), controller.exit);
router.post('/:studentId/re-enroll', authorize('learners.re_enroll'), requireWritableAcademicPeriod(), controller.reEnroll);

module.exports = router;
