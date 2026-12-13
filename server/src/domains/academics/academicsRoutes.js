const express = require('express');
const controller = require('./academicsController');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');
const {
  temporalContext,
  requireWritableAcademicPeriod,
} = require('../../shared/middleware/temporalContext');

const router = express.Router();

// Teachers (incl. class teachers and academic chairs) may also manage
// subjects; grades/streams remain academics.manage only.
function authorizeSubjectManager(req, res, next) {
  if (['teacher', 'class_teacher', 'academic_chair'].includes(req.user?.activeRole)) {
    return authorize()(req, res, next);
  }
  return authorize('academics.manage')(req, res, next);
}

router.use(authenticate, temporalContext);

router.get('/assignment-options', authorize('academics.manage'), controller.getAssignmentOptions);
router.get('/reference', authorize(), controller.getAcademicsReference);
router.get('/panel-head-options', authorize('academics.manage'), controller.getPanelHeadOptions);
router.post('/subjects', authorizeSubjectManager, requireWritableAcademicPeriod(), controller.saveSubject);
router.put('/subjects/:subjectId', authorizeSubjectManager, requireWritableAcademicPeriod(), controller.saveSubject);
router.delete('/subjects/:subjectId', authorizeSubjectManager, requireWritableAcademicPeriod(), controller.deleteSubject);
router.post('/grades', authorize('academics.manage'), requireWritableAcademicPeriod(), controller.createGradeLevel);
router.put('/grades/:gradeId', authorize('academics.manage'), requireWritableAcademicPeriod(), controller.updateGradeLevel);
router.delete('/grades/:gradeId', authorize('academics.manage'), requireWritableAcademicPeriod(), controller.deleteGradeLevel);
router.post('/streams', authorize('academics.manage'), requireWritableAcademicPeriod(), controller.createStream);
router.put('/streams/:streamId', authorize('academics.manage'), requireWritableAcademicPeriod(), controller.updateStream);
router.delete('/streams/:streamId', authorize('academics.manage'), requireWritableAcademicPeriod(), controller.deleteStream);

module.exports = router;
