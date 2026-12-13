const express = require('express');
const controller = require('./lessonController');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');
const {
  temporalContext,
  requireWritableAcademicPeriod,
} = require('../../shared/middleware/temporalContext');

const router = express.Router();

router.use(authenticate, temporalContext);

router.get('/', authorize('timetable.view'), controller.listTimetable);
router.get('/teachers', authorize('teachers.view'), controller.listScopedTeachers);
router.get('/missed-occurrences', authorize('lessons.status.manage'), controller.listMissedOccurrences);
router.get('/my-subjects', authorize('timetable.view'), controller.listMyTeacherSubjectAssignments);
router.get('/notifications', authorize('timetable.view'), controller.listTeacherNotifications);
router.delete('/notifications', authorize('timetable.view'), controller.deleteTeacherNotifications);
router.patch('/notifications/:notificationId/read', authorize('timetable.view'), controller.markTeacherNotificationRead);
router.get('/lesson-times', authorize('timetable.view'), controller.getLessonTimes);
router.put('/lesson-times', authorize('lessons.manage'), controller.updateLessonTimes);
router.get('/teacher-subjects', authorize('teacher_subjects.view'), controller.listTeacherSubjectAssignments);
router.post('/teacher-subjects', authorize('teacher_subjects.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.createTeacherSubjectAssignment);
router.put('/teacher-subjects/:assignmentId', authorize('teacher_subjects.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.updateTeacherSubjectAssignment);
router.delete('/teacher-subjects/:assignmentId', authorize('teacher_subjects.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.deleteTeacherSubjectAssignment);

router.post('/sessions', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.createSession);
router.put('/sessions/:sessionId', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.updateSession);
router.delete('/sessions/:sessionId', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.deleteSession);
router.post('/sessions/:sessionId/lesson-plans', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.createLessonPlan);
router.post('/sessions/:sessionId/assignments', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.createSessionAssignment);
router.put('/lesson-plans/:lessonPlanId', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.updateLessonPlan);
router.delete('/lesson-plans/:lessonPlanId', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.deleteLessonPlan);
router.post('/lesson-plans/:lessonPlanId/assignments', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.createLessonAssignment);
router.post('/sessions/:sessionId/lessons', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.createLesson);
router.put('/lessons/:lessonId', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.updateLesson);
router.delete('/lessons/:lessonId', authorize('lessons.manage'), requireWritableAcademicPeriod({ allowNextTerm: true }), controller.deleteLesson);
router.post('/lessons/:lessonId/status', authorize('lessons.status.manage'), requireWritableAcademicPeriod(), controller.recordLessonStatus);

module.exports = router;
