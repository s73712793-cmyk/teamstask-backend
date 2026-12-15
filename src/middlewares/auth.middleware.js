const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { createHttpError, requirePositiveInt } = require('../utils/validators');

async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw createHttpError(401, 'Authentication token is missing or malformed');
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw createHttpError(500, 'JWT_SECRET is not configured on the server');
    }

    const decoded = jwt.verify(token, secret);

    const [rows] = await pool.query(
      `SELECT id, full_name, email, job_title, avatar_url, is_active, created_at, updated_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [decoded.userId]
    );

    if (!rows.length || !rows[0].is_active) {
      throw createHttpError(401, 'User account not found or inactive');
    }

    req.user = rows[0];
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return next(createHttpError(401, 'Invalid or expired authentication token'));
    }
    return next(error);
  }
}

function authorizeTeamRole(allowedRoles = [], teamIdParam = 'teamId') {
  return async (req, res, next) => {
    try {
      const rawTeamId =
        req.params[teamIdParam] || req.body.team_id || req.body.teamId || req.query.team_id;

      const teamId = requirePositiveInt(rawTeamId, 'team_id');

      const [rows] = await pool.query(
        `SELECT role
         FROM team_members
         WHERE team_id = ? AND user_id = ?
         LIMIT 1`,
        [teamId, req.user.id]
      );

      if (!rows.length) {
        throw createHttpError(403, 'You are not a member of this team');
      }

      const memberRole = rows[0].role;
      if (allowedRoles.length > 0 && !allowedRoles.includes(memberRole)) {
        throw createHttpError(
          403,
          `Access denied. Required team role: ${allowedRoles.join(' or ')}`
        );
      }

      req.teamMembership = {
        teamId,
        role: memberRole,
      };
      next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  authenticateToken,
  authorizeTeamRole,
};