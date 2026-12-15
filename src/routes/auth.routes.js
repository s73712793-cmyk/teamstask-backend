const express = require('express');
const { register, login, getMe, updateMe } = require('../controllers/auth.controller');
const { authenticateToken } = require('../middlewares/auth.middleware');

const router = express.Router();

router.post('/auth/register', register);
router.post('/auth/login', login);
router.get('/auth/me', authenticateToken, getMe);
router.patch('/auth/me', authenticateToken, updateMe);

module.exports = router;