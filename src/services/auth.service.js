const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { isValidEmail, createHttpError } = require('../utils/validators');
const { createAndDispatchOtp, consumeOtp } = require('../utils/otpMailer');

function signToken(userId, role = 'user') {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw createHttpError(500, 'JWT_SECRET is not configured on the server');
  }
  return jwt.sign({ userId, role }, secret, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

async function getSystemSettingsMap() {
  const [rows] = await pool.query('SELECT setting_key, setting_value FROM system_settings');
  const map = {
    require_otp_on_login: 'true',
    require_security_question_on_login: 'true',
    allow_public_signup: 'true',
    allow_google_oauth: 'true',
    allow_github_oauth: 'true',
  };
  for (const row of rows) {
    map[row.setting_key] = row.setting_value;
  }
  return map;
}

async function getSafeUserById(userId) {
  const [users] = await pool.query(
    `SELECT id, full_name, email, job_title, avatar_url, role, is_verified, is_active, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [userId]
  );
  return users[0] || null;
}

async function saveSecurityQuestion(userId, securityQuestion) {
  if (!securityQuestion || !securityQuestion.answer || String(securityQuestion.answer).trim().length < 2) {
    throw createHttpError(400, 'A security verification question and answer are required');
  }

  const questionKey = (securityQuestion.question_key || 'custom_question').trim();
  const questionText = (securityQuestion.question_text || 'What is your security verification answer?').trim();
  const normalizedAnswer = String(securityQuestion.answer).trim().toLowerCase();
  const answerHash = await bcrypt.hash(normalizedAnswer, 10);

  await pool.query(
    `INSERT INTO user_security_questions (user_id, question_key, question_text, answer_hash)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       question_text = VALUES(question_text),
       answer_hash = VALUES(answer_hash)`,
    [userId, questionKey, questionText, answerHash]
  );
}

async function registerUser({ full_name, email, password, job_title, avatar_url, security_question }) {
  const settings = await getSystemSettingsMap();
  if (settings.allow_public_signup === 'false') {
    throw createHttpError(403, 'Public registration is currently disabled by the administrator');
  }

  if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
    throw createHttpError(400, 'full_name is required and must be at least 2 characters');
  }
  if (!isValidEmail(email)) {
    throw createHttpError(400, 'A valid email address is required');
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    throw createHttpError(400, 'password is required and must be at least 6 characters');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [existing] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
  if (existing.length > 0) {
    throw createHttpError(409, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const [result] = await pool.query(
    `INSERT INTO users (full_name, email, password_hash, job_title, avatar_url, role, is_verified)
     VALUES (?, ?, ?, ?, ?, 'user', 0)`,
    [
      full_name.trim(),
      normalizedEmail,
      passwordHash,
      job_title ? job_title.trim() : null,
      avatar_url ? avatar_url.trim() : null,
    ]
  );

  await saveSecurityQuestion(result.insertId, security_question);
  const otpMeta = await createAndDispatchOtp(normalizedEmail, 'signup');
  const user = await getSafeUserById(result.insertId);

  return {
    requires_otp: true,
    purpose: 'signup',
    email: normalizedEmail,
    user,
    ...otpMeta,
  };
}

async function sendOtp({ email, purpose = 'login' }) {
  if (!isValidEmail(email)) {
    throw createHttpError(400, 'A valid email address is required');
  }
  const normalizedEmail = email.trim().toLowerCase();
  const [users] = await pool.query('SELECT id, is_active FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
  if (!users.length || !users[0].is_active) {
    throw createHttpError(404, 'Account not found or inactive');
  }

  const validPurpose = ['signup', 'login', 'password_reset'].includes(purpose) ? purpose : 'login';
  const otpMeta = await createAndDispatchOtp(normalizedEmail, validPurpose);
  return {
    email: normalizedEmail,
    purpose: validPurpose,
    ...otpMeta,
  };
}

async function verifyOtp({ email, code, purpose = 'signup' }) {
  if (!isValidEmail(email)) {
    throw createHttpError(400, 'A valid email address is required');
  }
  const normalizedEmail = email.trim().toLowerCase();
  await consumeOtp(normalizedEmail, purpose, code);

  const [rows] = await pool.query('SELECT id, role, is_active FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
  if (!rows.length || !rows[0].is_active) {
    throw createHttpError(404, 'User account not found');
  }

  if (purpose === 'signup') {
    await pool.query('UPDATE users SET is_verified = 1 WHERE id = ?', [rows[0].id]);
  }

  const user = await getSafeUserById(rows[0].id);
  const token = signToken(user.id, user.role);
  return { token, user };
}

async function loginUser({ email, password }) {
  if (!isValidEmail(email)) {
    throw createHttpError(400, 'A valid email address is required');
  }
  if (!password || typeof password !== 'string') {
    throw createHttpError(400, 'password is required');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [rows] = await pool.query(
    `SELECT id, password_hash, role, is_verified, is_active
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [normalizedEmail]
  );

  if (!rows.length || !rows[0].password_hash) {
    throw createHttpError(401, 'Invalid email or password');
  }

  const record = rows[0];
  if (!record.is_active) {
    throw createHttpError(403, 'Account is deactivated. Contact an administrator.');
  }

  const passwordMatches = await bcrypt.compare(password, record.password_hash);
  if (!passwordMatches) {
    throw createHttpError(401, 'Invalid email or password');
  }

  if (!record.is_verified) {
    const otpMeta = await createAndDispatchOtp(normalizedEmail, 'signup');
    return {
      requires_otp: true,
      purpose: 'signup',
      email: normalizedEmail,
      message: 'Please verify your email with the 6-digit OTP code first.',
      ...otpMeta,
    };
  }

  const settings = await getSystemSettingsMap();
  const [questions] = await pool.query(
    `SELECT id, question_key, question_text, answer_hash
     FROM user_security_questions
     WHERE user_id = ?
     ORDER BY id ASC
     LIMIT 1`,
    [record.id]
  );

  if (settings.require_security_question_on_login === 'true' && questions.length > 0) {
    return {
      requires_security_question: true,
      email: normalizedEmail,
      question_key: questions[0].question_key,
      question_text: questions[0].question_text,
    };
  }

  if (settings.require_otp_on_login === 'true') {
    const otpMeta = await createAndDispatchOtp(normalizedEmail, 'login');
    return {
      requires_otp: true,
      purpose: 'login',
      email: normalizedEmail,
      ...otpMeta,
    };
  }

  const user = await getSafeUserById(record.id);
  const token = signToken(user.id, user.role);
  return { token, user };
}

async function verifyLoginSecurityAnswer({ email, answer }) {
  if (!isValidEmail(email) || !answer || typeof answer !== 'string') {
    throw createHttpError(400, 'Email and security question answer are required');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [users] = await pool.query(
    'SELECT id, role, is_active FROM users WHERE email = ? LIMIT 1',
    [normalizedEmail]
  );
  if (!users.length || !users[0].is_active) {
    throw createHttpError(401, 'Invalid account');
  }

  const [questions] = await pool.query(
    `SELECT answer_hash
     FROM user_security_questions
     WHERE user_id = ?
     ORDER BY id ASC
     LIMIT 1`,
    [users[0].id]
  );
  if (!questions.length) {
    throw createHttpError(400, 'No security question configured for this account');
  }

  const matches = await bcrypt.compare(answer.trim().toLowerCase(), questions[0].answer_hash);
  if (!matches) {
    throw createHttpError(401, 'Incorrect security question answer');
  }

  const settings = await getSystemSettingsMap();
  if (settings.require_otp_on_login === 'true') {
    const otpMeta = await createAndDispatchOtp(normalizedEmail, 'login');
    return {
      requires_otp: true,
      purpose: 'login',
      email: normalizedEmail,
      ...otpMeta,
    };
  }

  const user = await getSafeUserById(users[0].id);
  const token = signToken(user.id, user.role);
  return { token, user };
}

async function updateUserProfile(userId, { full_name, job_title, avatar_url }) {
  const updates = [];
  const params = [];

  if (full_name !== undefined) {
    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      throw createHttpError(400, 'full_name must be at least 2 characters');
    }
    updates.push('full_name = ?');
    params.push(full_name.trim());
  }
  if (job_title !== undefined) {
    updates.push('job_title = ?');
    params.push(job_title ? job_title.trim() : null);
  }
  if (avatar_url !== undefined) {
    updates.push('avatar_url = ?');
    params.push(avatar_url ? avatar_url.trim() : null);
  }

  if (updates.length > 0) {
    params.push(userId);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
  }

  return getSafeUserById(userId);
}

module.exports = {
  signToken,
  getSystemSettingsMap,
  getSafeUserById,
  registerUser,
  sendOtp,
  verifyOtp,
  loginUser,
  verifyLoginSecurityAnswer,
  updateUserProfile,
};
