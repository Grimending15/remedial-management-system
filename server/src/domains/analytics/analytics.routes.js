const express = require('express');
const controller = require('./analyticsController');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');
const { temporalContext } = require('../../shared/middleware/temporalContext');

const router = express.Router();

router.use(authenticate, temporalContext);

// Role-scoped analytics: req.authScope (set by authorize) narrows every
// aggregation to the caller's assigned sections/classes/streams/subjects
// (or their own records for teachers/parents).
router.get('/overview', authorize(), controller.getOverview);

module.exports = router;
