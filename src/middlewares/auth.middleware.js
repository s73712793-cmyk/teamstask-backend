const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { createHttpError } = require('../utils/validators');

async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      throw createHttpError(401, 'Authentication token is required');
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw createHttpError(500, 'JWT_SECRET is not configured on the server');
    }

    const decoded = jwt.verify(token, secret);
    const [rows] = await pool.query(
      `SELECT id, full_name, email, job_title, avatar_url, role, is_verified, is_active, created_at, updated_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [decoded.userId]
    );

    if (!rows.length || !rows[0].is_active) {
      throw createHttpError(401, 'Invalid or inactive user account');
    }

    req.user = rows[0];
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return next(createHttpError(401, 'Invalid or expired authentication token'));
    }
    next(err);
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(createHttpError(403, 'Admin privileges are required for this action'));
  }
  next();
}


function authorizeTeamRole(allowedRoles = []) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required',
        });
      }
      if (!Array.isArray(allowedRoles) || allowedRoles.length === 0 || req.user.role === 'admin') {
        return next();
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  authenticateToken,
  requireAdmin,,
  authorizeTeamRole,
};
