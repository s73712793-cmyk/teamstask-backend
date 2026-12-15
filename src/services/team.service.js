const { pool } = require('../config/db');
const { createHttpError, requirePositiveInt, isValidEmail } = require('../utils/validators');
const { recordActivity } = require('./activity.service');

const VALID_TEAM_ROLES = ['Admin', 'Team Leader', 'Member'];

async function createTeam(userId, { name, description }) {
  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    throw createHttpError(400, 'Team name is required and must be at least 2 characters');
  }

  const trimmedName = name.trim();
  const trimmedDesc = description ? String(description).trim() : null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [teamResult] = await connection.query(
      `INSERT INTO teams (name, description, created_by)
       VALUES (?, ?, ?)`,
      [trimmedName, trimmedDesc, userId]
    );

    const teamId = teamResult.insertId;

    await connection.query(
      `INSERT INTO team_members (team_id, user_id, role)
       VALUES (?, ?, 'Admin')`,
      [teamId, userId]
    );

    await recordActivity(
      {
        team_id: teamId,
        actor_id: userId,
        action_type: 'TEAM_CREATED',
        entity_type: 'team',
        description: `Created team "${trimmedName}"`,
      },
      connection
    );

    await connection.commit();

    const [teams] = await pool.query(
      `SELECT t.id, t.name, t.description, t.created_by, t.created_at, t.updated_at, tm.role AS my_role
       FROM teams t
       JOIN team_members tm ON tm.team_id = t.id AND tm.user_id = ?
       WHERE t.id = ?
       LIMIT 1`,
      [userId, teamId]
    );

    return teams[0];
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function listUserTeams(userId) {
  const [rows] = await pool.query(
    `SELECT
       t.id,
       t.name,
       t.description,
       t.created_by,
       t.created_at,
       t.updated_at,
       tm.role AS my_role,
       (SELECT COUNT(*) FROM team_members tm2 WHERE tm2.team_id = t.id) AS member_count,
       (SELECT COUNT(*) FROM projects p WHERE p.team_id = t.id) AS project_count
     FROM teams t
     JOIN team_members tm ON tm.team_id = t.id
     WHERE tm.user_id = ?
     ORDER BY t.created_at DESC`,
    [userId]
  );

  return rows;
}

async function getTeamById(teamId, userId) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');

  const [teams] = await pool.query(
    `SELECT t.id, t.name, t.description, t.created_by, t.created_at, t.updated_at, tm.role AS my_role
     FROM teams t
     JOIN team_members tm ON tm.team_id = t.id AND tm.user_id = ?
     WHERE t.id = ?
     LIMIT 1`,
    [userId, validTeamId]
  );

  if (!teams.length) {
    throw createHttpError(404, 'Team not found or access denied');
  }

  const [members] = await pool.query(
    `SELECT
       u.id AS user_id,
       u.full_name,
       u.email,
       u.job_title,
       u.avatar_url,
       tm.role,
       tm.joined_at
     FROM team_members tm
     JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = ?
     ORDER BY FIELD(tm.role, 'Admin', 'Team Leader', 'Member'), u.full_name ASC`,
    [validTeamId]
  );

  return {
    ...teams[0],
    members,
  };
}

async function updateTeam(teamId, actorId, { name, description }) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');
  const updates = [];
  const params = [];

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2) {
      throw createHttpError(400, 'Team name must be at least 2 characters');
    }
    updates.push('name = ?');
    params.push(name.trim());
  }

  if (description !== undefined) {
    updates.push('description = ?');
    params.push(description ? String(description).trim() : null);
  }

  if (!updates.length) {
    throw createHttpError(400, 'Provide at least name or description to update');
  }

  params.push(validTeamId);
  await pool.query(`UPDATE teams SET ${updates.join(', ')} WHERE id = ?`, params);

  await recordActivity({
    team_id: validTeamId,
    actor_id: actorId,
    action_type: 'TEAM_UPDATED',
    entity_type: 'team',
    description: 'Updated team settings',
  });

  return getTeamById(validTeamId, actorId);
}

async function addTeamMember(teamId, actorId, actorRole, { email, user_id, role = 'Member' }) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');

  if (!VALID_TEAM_ROLES.includes(role)) {
    throw createHttpError(400, `Invalid role. Allowed roles: ${VALID_TEAM_ROLES.join(', ')}`);
  }

  if (role === 'Admin' && actorRole !== 'Admin') {
    throw createHttpError(403, 'Only a team Admin can assign the Admin role');
  }

  let targetUsers = [];
  if (user_id !== undefined) {
    const validUserId = requirePositiveInt(user_id, 'user_id');
    [targetUsers] = await pool.query(
      'SELECT id, full_name, email, is_active FROM users WHERE id = ? LIMIT 1',
      [validUserId]
    );
  } else if (email && isValidEmail(email)) {
    [targetUsers] = await pool.query(
      'SELECT id, full_name, email, is_active FROM users WHERE email = ? LIMIT 1',
      [email.trim().toLowerCase()]
    );
  } else {
    throw createHttpError(400, 'Provide a valid user email or user_id');
  }

  if (!targetUsers.length || !targetUsers[0].is_active) {
    throw createHttpError(404, 'Target user not found or inactive');
  }

  const targetUser = targetUsers[0];

  const [existing] = await pool.query(
    'SELECT id FROM team_members WHERE team_id = ? AND user_id = ? LIMIT 1',
    [validTeamId, targetUser.id]
  );
  if (existing.length > 0) {
    throw createHttpError(409, 'User is already a member of this team');
  }

  await pool.query(
    `INSERT INTO team_members (team_id, user_id, role)
     VALUES (?, ?, ?)`,
    [validTeamId, targetUser.id, role]
  );

  await recordActivity({
    team_id: validTeamId,
    actor_id: actorId,
    action_type: 'TEAM_MEMBER_ADDED',
    entity_type: 'team',
    description: `Added ${targetUser.full_name} (${role}) to the team`,
    metadata: { added_user_id: targetUser.id, role },
  });

  return getTeamById(validTeamId, actorId);
}

async function updateTeamMemberRole(teamId, targetUserId, actorId, { role }) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');
  const validTargetUserId = requirePositiveInt(targetUserId, 'userId');

  if (!VALID_TEAM_ROLES.includes(role)) {
    throw createHttpError(400, `Invalid role. Allowed roles: ${VALID_TEAM_ROLES.join(', ')}`);
  }

  const [members] = await pool.query(
    `SELECT tm.role, u.full_name
     FROM team_members tm
     JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = ? AND tm.user_id = ?
     LIMIT 1`,
    [validTeamId, validTargetUserId]
  );

  if (!members.length) {
    throw createHttpError(404, 'Team member not found');
  }

  const currentMember = members[0];
  if (currentMember.role === 'Admin' && role !== 'Admin') {
    const [adminCountRows] = await pool.query(
      "SELECT COUNT(*) AS count FROM team_members WHERE team_id = ? AND role = 'Admin'",
      [validTeamId]
    );
    if (adminCountRows[0].count <= 1) {
      throw createHttpError(400, 'Cannot demote the only remaining Admin of the team');
    }
  }

  await pool.query(
    'UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?',
    [role, validTeamId, validTargetUserId]
  );

  await recordActivity({
    team_id: validTeamId,
    actor_id: actorId,
    action_type: 'TEAM_MEMBER_ROLE_UPDATED',
    entity_type: 'team',
    description: `Changed ${currentMember.full_name}'s role to ${role}`,
    metadata: { target_user_id: validTargetUserId, role },
  });

  return getTeamById(validTeamId, actorId);
}

async function removeTeamMember(teamId, targetUserId, actorId, actorRole) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');
  const validTargetUserId = requirePositiveInt(targetUserId, 'userId');

  if (actorRole !== 'Admin' && actorId !== validTargetUserId) {
    throw createHttpError(403, 'Only a team Admin can remove other members');
  }

  const [members] = await pool.query(
    `SELECT tm.role, u.full_name
     FROM team_members tm
     JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = ? AND tm.user_id = ?
     LIMIT 1`,
    [validTeamId, validTargetUserId]
  );

  if (!members.length) {
    throw createHttpError(404, 'Team member not found');
  }

  const targetMember = members[0];
  if (targetMember.role === 'Admin') {
    const [adminCountRows] = await pool.query(
      "SELECT COUNT(*) AS count FROM team_members WHERE team_id = ? AND role = 'Admin'",
      [validTeamId]
    );
    if (adminCountRows[0].count <= 1) {
      throw createHttpError(400, 'Cannot remove the only remaining Admin from the team');
    }
  }

  await pool.query('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [
    validTeamId,
    validTargetUserId,
  ]);

  await recordActivity({
    team_id: validTeamId,
    actor_id: actorId,
    action_type: 'TEAM_MEMBER_REMOVED',
    entity_type: 'team',
    description: `Removed ${targetMember.full_name} from the team`,
    metadata: { removed_user_id: validTargetUserId },
  });

  return { removedUserId: validTargetUserId };
}

module.exports = {
  createTeam,
  listUserTeams,
  getTeamById,
  updateTeam,
  addTeamMember,
  updateTeamMemberRole,
  removeTeamMember,
};
