const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { isValidEmail, createHttpError } = require('../utils/validators');

function signToken(userId) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw createHttpError(500, 'JWT_SECRET is not configured on the server');
  }
  return jwt.sign({ userId }, secret, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

async function registerUser({ full_name, email, password, job_title, avatar_url }) {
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

  const [existing] = await pool.query(
    'SELECT id FROM users WHERE email = ? LIMIT 1',
    [normalizedEmail]
  );
  if (existing.length > 0) {
    throw createHttpError(409, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const [result] = await pool.query(
    `INSERT INTO users (full_name, email, password_hash, job_title, avatar_url)
     VALUES (?, ?, ?, ?, ?)`,
    [
      full_name.trim(),
      normalizedEmail,
      passwordHash,
      job_title ? job_title.trim() : null,
      avatar_url ? avatar_url.trim() : null,
    ]
  );

  const [users] = await pool.query(
    `SELECT id, full_name, email, job_title, avatar_url, is_active, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [result.insertId]
  );

  const user = users[0];
  const token = signToken(user.id);

  return { token, user };
}

async function loginUser({ email, password }) {
  if (!isValidEmail(email) || !password) {
    throw createHttpError(400, 'Valid email and password are required');
  }

  const normalizedEmail = email.trim().toLowerCase();

  const [rows] = await pool.query(
    `SELECT id, full_name, email, password_hash, job_title, avatar_url, is_active, created_at, updated_at
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [normalizedEmail]
  );

  if (!rows.length) {
    throw createHttpError(401, 'Invalid email or password');
  }

  const userRow = rows[0];
  if (!userRow.is_active) {
    throw createHttpError(403, 'Account is deactivated');
  }

  const passwordMatches = await bcrypt.compare(password, userRow.password_hash);
  if (!passwordMatches) {
    throw createHttpError(401, 'Invalid email or password');
  }

  const { password_hash, ...safeUser } = userRow;
  const token = signToken(safeUser.id);

  return { token, user: safeUser };
}

async function updateUserProfile(userId, { full_name, job_title, avatar_url }) {
  const updates = [];
  const params = [];

  if (full_name !== undefined) {
    if (typeof full_name !== 'string' || full_name.trim().length < 2) {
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

  if (!updates.length) {
    throw createHttpError(400, 'Provide at least one profile field to update');
  }

  params.push(userId);
  await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

  const [rows] = await pool.query(
    `SELECT id, full_name, email, job_title, avatar_url, is_active, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [userId]
  );

  return rows[0];
}

module.exports = {
  registerUser,
  loginUser,
  updateUserProfile,
};