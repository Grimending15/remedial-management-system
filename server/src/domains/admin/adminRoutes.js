const express = require('express');
const controller = require('./adminController');
const { authenticate } = require('../../shared/middleware/authenticate');
const { authorize } = require('../../shared/middleware/authorize');

const router = express.Router();

router.use(authenticate);

// Users
router.get('/users', authorize('users.manage'), controller.listUsers);
router.get('/users/:userId', authorize('users.manage'), controller.getUser);
router.post('/users', authorize('users.manage'), controller.createUser);
router.delete('/users/:userId', authorize('users.manage'), controller.deleteUser);
router.put('/users/:userId/roles', authorize('users.manage'), controller.assignUserRoles);
router.get('/parents', authorize('parents.manage'), controller.listParents);
router.get('/parents/students', authorize('parents.manage'), controller.listParentStudents);
router.post('/parents', authorize('parents.manage'), controller.createParent);

// Roles
router.get('/roles', authorize('users.manage'), controller.listRoles);
router.put('/roles/:roleId/permissions', authorize('users.manage'), controller.updateRolePermissions);

// Permissions & Overrides
router.get('/permissions', authorize('users.manage'), controller.listPermissions);
router.post('/users/:userId/overrides', authorize('users.manage'), controller.upsertUserOverride);
router.delete('/users/:userId/overrides/:permissionId', authorize('users.manage'), controller.deleteUserOverride);

module.exports = router;
