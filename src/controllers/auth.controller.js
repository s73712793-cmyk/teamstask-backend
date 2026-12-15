const {
  registerUser,
  sendOtp,
  verifyOtp,
  loginUser,
  verifyLoginSecurityAnswer,
  updateUserProfile,
} = require('../services/auth.service');

async function register(req, res, next) {
  try {
    const result = await registerUser(req.body);
    res.status(201).json({
      success: true,
      message: 'Registration initiated. Verify your OTP code to complete sign up.',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

async function requestOtp(req, res, next) {
  try {
    const result = await sendOtp(req.body);
    res.status(200).json({
      success: true,
      message: 'OTP sent',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

async function confirmOtp(req, res, next) {
  try {
    const result = await verifyOtp(req.body);
    res.status(200).json({
      success: true,
      message: 'OTP verified successfully',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const result = await loginUser(req.body);
    res.status(200).json({
      success: true,
      message: result.token ? 'Login successful' : 'Additional verification required',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

async function verifySecurityQuestion(req, res, next) {
  try {
    const result = await verifyLoginSecurityAnswer(req.body);
    res.status(200).json({
      success: true,
      message: result.token ? 'Security verification passed' : 'OTP required to finish login',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

async function getMe(req, res, next) {
  try {
    res.status(200).json({
      success: true,
      data: { user: req.user },
    });
  } catch (err) {
    next(err);
  }
}

async function updateMe(req, res, next) {
  try {
    const user = await updateUserProfile(req.user.id, req.body);
    res.status(200).json({
      success: true,
      message: 'Profile updated',
      data: { user },
    });
  } catch (err) {
    next(err);
  }
}

async function logout(req, res, next) {
  try {
    res.status(200).json({
      success: true,
      message: 'Signed out successfully',
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  register,
  requestOtp,
  confirmOtp,
  login,
  verifySecurityQuestion,
  getMe,
  updateMe,
  logout,
};
