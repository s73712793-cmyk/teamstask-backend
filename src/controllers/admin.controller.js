const { pool } = require('../config/db');
const { createHttpError } = require('../utils/validators');
const { getSystemSettingsMap } = require('../services/auth.service');

const ALLOWED_SETTING_KEYS = new Set([
  'require_otp_on_login',
  'require_security_question_on_login',
  'allow_public_signup',
  'allow_google_oauth',
  'allow_github_oauth',
]);

async function getSettings(req, res, next) {
  try {
    const settings = await getSystemSettingsMap();
    res.status(200).json({ success: true, data: { settings } });
  } catch (err) {
    next(err);
  }
}

async function updateSettings(req, res, next) {
  try {
    const incoming = req.body && typeof req.body === 'object' ? req.body.settings || req.body : {};
    const entries = Object.entries(incoming).filter(([key]) => ALLOWED_SETTING_KEYS.has(key));

    for (const [key, value] of entries) {
      await pool.query(
        `INSERT INTO system_settings (setting_key, setting_value, updated_by)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           setting_value = VALUES(setting_value),
           updated_by = VALUES(updated_by)`,
        [key, String(value), req.user.id]
      );
    }

    const settings = await getSystemSettingsMap();
    res.status(200).json({
      success: true,
      message: 'Admin settings updated',
      data: { settings },
    });
  } catch (err) {
    next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const [users] = await pool.query(
      `SELECT id, full_name, email, job_title, role, is_verified, is_active, created_at
       FROM users
       ORDER BY id ASC`
    );
    res.status(200).json({ success: true, data: { users } });
  } catch (err) {
    next(err);
  }
}

async function updateUserAccess(req, res, next) {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      throw createHttpError(400, 'Invalid user ID');
    }

    const { role, is_active } = req.body || {};
    const updates = [];
    const params = [];

    if (role !== undefined) {
      if (!['user', 'admin'].includes(role)) {
        throw createHttpError(400, 'role must be either "user" or "admin"');
      }
      updates.push('role = ?');
      params.push(role);
    }

    if (is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(is_active ? 1 : 0);
    }

    if (updates.length > 0) {
      params.push(targetId);
      await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    const [rows] = await pool.query(
      `SELECT id, full_name, email, job_title, role, is_verified, is_active, created_at
       FROM users WHERE id = ? LIMIT 1`,
      [targetId]
    );
    if (!rows.length) {
      throw createHttpError(404, 'User not found');
    }

    res.status(200).json({ success: true, data: { user: rows[0] } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getSettings,
  updateSettings,
  listUsers,
  updateUserAccess,
};
