const express = require('express');
const {
  register,
  requestOtp,
  confirmOtp,
  login,
  verifySecurityQuestion,
  getMe,
  updateMe,
  logout,
} = require('../controllers/auth.controller');
const { authenticateToken } = require('../middlewares/auth.middleware');

const router = express.Router();

router.post('/auth/register', register);
router.post('/auth/send-otp', requestOtp);
router.post('/auth/verify-otp', confirmOtp);
router.post('/auth/login', login);
router.post('/auth/verify-security-question', verifySecurityQuestion);
router.post('/auth/logout', authenticateToken, logout);
router.get('/auth/me', authenticateToken, getMe);
router.patch('/auth/me', authenticateToken, updateMe);

module.exports = router;
