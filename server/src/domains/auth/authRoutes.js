const express = require('express');
const authController = require('./authController');
const { authenticate } = require('../../shared/middleware/authenticate');

const router = express.Router();

router.post('/login/parent', authController.loginParent);
router.post('/login/staff', authController.loginStaff);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

router.get('/me', authenticate, authController.me);
router.post('/switch-role', authenticate, authController.switchRole);
router.patch('/profile', authenticate, authController.updateProfile);
router.post('/change-password', authenticate, authController.changePassword);

module.exports = router;
