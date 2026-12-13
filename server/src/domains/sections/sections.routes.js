const express = require('express');
const { listSections } = require('./sections.controller');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');

const router = express.Router();

router.get('/', authenticate, authorize(), listSections);

module.exports = router;
