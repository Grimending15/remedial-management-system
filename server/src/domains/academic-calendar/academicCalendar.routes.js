const express = require('express');
const controller = require('./academicCalendar.controller');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');
const { temporalContext } = require('../../shared/middleware/temporalContext');
const { AppError } = require('../../shared/middleware/errorHandler');

const router = express.Router();

function requireCalendarAdmin(req, _res, next) {
  if (!['admin', 'superadmin'].includes(req.user?.activeRole)) {
    return next(
      new AppError(
        'Only admins and superadmins can manually activate academic periods.',
        403,
        'CALENDAR_ADMIN_REQUIRED'
      )
    );
  }
  return next();
}

function optionalAuthenticate(req, res, next) {
  if (!req.headers.authorization) return next();
  return authenticate(req, res, next);
}

function optionalAuthorize(req, res, next) {
  if (!req.user) return next();
  return authorize()(req, res, next);
}

// Public bootstrap context needed by <BootLoader /> before login
router.get('/context', optionalAuthenticate, optionalAuthorize, temporalContext, controller.getCalendarContext);
router.get('/years', authenticate, controller.listAcademicYears);
router.post('/years', authenticate, authorize('calendar.manage'), controller.createAcademicYear);
router.patch('/years/:yearId', authenticate, authorize('calendar.manage'), controller.updateAcademicYear);
router.delete('/years/:yearId', authenticate, authorize('calendar.manage'), controller.deleteAcademicYear);
router.post('/years/:yearId/set-current', authenticate, requireCalendarAdmin, authorize('calendar.manage'), controller.setCurrentAcademicYear);
router.post('/terms', authenticate, authorize('calendar.manage'), controller.createTerm);
router.patch('/terms/:termId', authenticate, authorize('calendar.manage'), controller.updateTerm);
router.delete('/terms/:termId', authenticate, authorize('calendar.manage'), controller.deleteTerm);
router.post('/terms/:termId/set-current', authenticate, requireCalendarAdmin, authorize('calendar.manage'), controller.setCurrentTerm);
router.post('/activation/automatic', authenticate, requireCalendarAdmin, authorize('calendar.manage'), controller.useAutomaticActivation);

module.exports = router;
