const express = require('express');
const { authenticateToken, requireAdmin } = require('../middlewares/auth.middleware');
const {
  getSettings,
  updateSettings,
  listUsers,
  updateUserAccess,
} = require('../controllers/admin.controller');

const router = express.Router();

router.use(authenticateToken, requireAdmin);
router.get('/admin/settings', getSettings);
router.patch('/admin/settings', updateSettings);
router.get('/admin/users', listUsers);
router.patch('/admin/users/:id', updateUserAccess);

module.exports = router;
