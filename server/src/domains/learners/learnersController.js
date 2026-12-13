const learnersService = require('./learnersService');

async function listLearners(req, res, next) {
  try {
    const data = await learnersService.listLearners({
      temporalContext: req.temporalContext,
      authScope: req.authScope,
      status: req.query.status,
      activeRole: req.user.activeRole,
    });
    return res.json({ success: true, data, meta: { temporalContext: req.temporalContext } });
  } catch (err) {
    return next(err);
  }
}

async function listManageableLearners(req, res, next) {
  try {
    const data = await learnersService.listManageableLearners(
      req.query.streamId,
      req.authScope,
      req.user.activeRole,
      req.temporalContext,
      req.query.search || '',
      { page: req.query.page, limit: req.query.limit }
    );
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function createLearner(req, res, next) {
  try {
    const data = await learnersService.saveLearner({
      ...req.body,
      enrollment: {
        ...req.body.enrollment,
        academicYearId: req.temporalContext.academicYearId,
        termId: req.temporalContext.termId,
      },
      authScope: req.authScope,
      activeRole: req.user.activeRole,
    });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function updateLearner(req, res, next) {
  try {
    const data = await learnersService.saveLearner({
      ...req.body,
      studentId: Number(req.params.studentId),
      authScope: req.authScope,
      activeRole: req.user.activeRole,
    });
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function deleteLearner(req, res, next) {
  try {
    await learnersService.deleteLearner(
      Number(req.params.studentId),
      req.authScope,
      req.user.activeRole,
      req.body.passcode,
      req.user.id
    );
    return res.json({ success: true, message: 'Student deleted' });
  } catch (err) {
    return next(err);
  }
}

async function getSyncPreview(req, res, next) {
  try {
    const data = await learnersService.getSyncPreview(
      Number(req.query.targetAcademicYearId),
      Number(req.query.targetTermId),
      req.authScope,
      req.user.activeRole
    );
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function confirmSyncLearners(req, res, next) {
  try {
    const data = await learnersService.confirmSyncLearners(
      req.body.selections,
      Number(req.body.targetAcademicYearId),
      Number(req.body.targetTermId),
      req.authScope,
      req.user.activeRole,
      req.temporalContext
    );
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function listExitedGrade6(req, res, next) {
  try {
    const data = await learnersService.listExitedGrade6Learners(req.authScope);
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function deleteExitedGrade6(req, res, next) {
  try {
    const data = await learnersService.deleteExitedGrade6Learners(
      req.authScope,
      req.user.activeRole,
      req.body.passcode,
      req.user.id
    );
    return res.json({ success: true, message: 'Exited Grade 6 students deleted', data });
  } catch (err) {
    return next(err);
  }
}

async function exit(req, res, next) {
  try {
    const studentId = Number(req.params.studentId);
    await learnersService.assertEnrollmentInScope(
      req.body.enrollmentId,
      studentId,
      req.authScope,
      req.temporalContext
    );
    const data = await learnersService.exitLearner({
      ...req.body,
      studentId,
      temporalContext: req.temporalContext,
    });
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function reEnroll(req, res, next) {
  try {
    await learnersService.assertStudentInScope(Number(req.params.studentId), req.authScope);
    const data = await learnersService.reEnrollAfterGrade6Exit({
      ...req.body,
      studentId: Number(req.params.studentId),
      targetAcademicYearId: req.temporalContext.academicYearId,
      targetTermId: req.temporalContext.termId,
      temporalContext: req.temporalContext,
    });
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

async function history(req, res, next) {
  try {
    const data = await learnersService.getLearnerRetainedHistory(
      Number(req.params.studentId),
      req.authScope
    );
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listLearners,
  listManageableLearners,
  createLearner,
  updateLearner,
  deleteLearner,
  deleteExitedGrade6,
  listExitedGrade6,
  exit,
  reEnroll,
  history,
  getSyncPreview,
  confirmSyncLearners,
};
