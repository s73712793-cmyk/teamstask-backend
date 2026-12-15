const { pool } = require('../config/db');
const { createHttpError, requirePositiveInt } = require('../utils/validators');
const { recordActivity } = require('./activity.service');

const VALID_PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed', 'archived'];

function normalizeDate(value, fieldName) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const str = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw createHttpError(400, `${fieldName} must be in YYYY-MM-DD format`);
  }
  return str;
}

async function getProjectAccessContext(projectId, userId) {
  const validProjectId = requirePositiveInt(projectId, 'projectId');

  const [rows] = await pool.query(
    `SELECT
       p.*,
       tm.role AS team_role,
       CASE WHEN pm.user_id IS NULL THEN 0 ELSE 1 END AS is_project_member
     FROM projects p
     JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = ?
     LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
     WHERE p.id = ?
     LIMIT 1`,
    [userId, userId, validProjectId]
  );

  if (!rows.length) {
    throw createHttpError(404, 'Project not found or access denied');
  }

  return rows[0];
}

function canManageProject(context) {
  return context.team_role === 'Admin' || context.team_role === 'Team Leader';
}

async function createProject(
  teamId,
  actorId,
  { name, description, status = 'planning', start_date, due_date }
) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');

  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    throw createHttpError(400, 'Project name is required and must be at least 2 characters');
  }

  if (!VALID_PROJECT_STATUSES.includes(status)) {
    throw createHttpError(
      400,
      `Invalid status. Allowed values: ${VALID_PROJECT_STATUSES.join(', ')}`
    );
  }

  const normalizedStartDate = normalizeDate(start_date, 'start_date');
  const normalizedDueDate = normalizeDate(due_date, 'due_date');
  const trimmedName = name.trim();
  const trimmedDesc = description ? String(description).trim() : null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [result] = await connection.query(
      `INSERT INTO projects (team_id, name, description, status, start_date, due_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        validTeamId,
        trimmedName,
        trimmedDesc,
        status,
        normalizedStartDate,
        normalizedDueDate,
        actorId,
      ]
    );

    const projectId = result.insertId;

    await connection.query(
      `INSERT INTO project_members (project_id, user_id)
       VALUES (?, ?)`,
      [projectId, actorId]
    );

    await recordActivity(
      {
        team_id: validTeamId,
        project_id: projectId,
        actor_id: actorId,
        action_type: 'PROJECT_CREATED',
        entity_type: 'project',
        description: `Created project "${trimmedName}"`,
      },
      connection
    );

    await connection.commit();
    return getProjectById(projectId, actorId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function listTeamProjects(teamId, userId) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');

  const [membership] = await pool.query(
    'SELECT role FROM team_members WHERE team_id = ? AND user_id = ? LIMIT 1',
    [validTeamId, userId]
  );
  if (!membership.length) {
    throw createHttpError(403, 'You are not a member of this team');
  }

  const [projects] = await pool.query(
    `SELECT
       p.*,
       u.full_name AS created_by_name,
       (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) AS member_count,
       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS total_tasks,
       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'todo') AS todo_tasks,
       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'in_progress') AS in_progress_tasks,
       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'review') AS review_tasks,
       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS done_tasks
     FROM projects p
     JOIN users u ON u.id = p.created_by
     WHERE p.team_id = ?
     ORDER BY p.created_at DESC`,
    [validTeamId]
  );

  return projects;
}

async function getProjectById(projectId, userId) {
  const context = await getProjectAccessContext(projectId, userId);

  const [members] = await pool.query(
    `SELECT
       u.id AS user_id,
       u.full_name,
       u.email,
       u.job_title,
       u.avatar_url,
       tm.role AS team_role,
       pm.assigned_at
     FROM project_members pm
     JOIN projects p ON p.id = pm.project_id
     JOIN users u ON u.id = pm.user_id
     LEFT JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = pm.user_id
     WHERE pm.project_id = ?
     ORDER BY u.full_name ASC`,
    [context.id]
  );

  return {
    ...context,
    members,
  };
}

async function updateProject(
  projectId,
  actorId,
  { name, description, status, start_date, due_date }
) {
  const context = await getProjectAccessContext(projectId, actorId);
  if (!canManageProject(context)) {
    throw createHttpError(403, 'Insufficient permissions to update this project');
  }

  const updates = [];
  const params = [];

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2) {
      throw createHttpError(400, 'Project name must be at least 2 characters');
    }
    updates.push('name = ?');
    params.push(name.trim());
  }

  if (description !== undefined) {
    updates.push('description = ?');
    params.push(description ? String(description).trim() : null);
  }

  if (status !== undefined) {
    if (!VALID_PROJECT_STATUSES.includes(status)) {
      throw createHttpError(
        400,
        `Invalid status. Allowed values: ${VALID_PROJECT_STATUSES.join(', ')}`
      );
    }
    updates.push('status = ?');
    params.push(status);
  }

  if (start_date !== undefined) {
    updates.push('start_date = ?');
    params.push(normalizeDate(start_date, 'start_date'));
  }

  if (due_date !== undefined) {
    updates.push('due_date = ?');
    params.push(normalizeDate(due_date, 'due_date'));
  }

  if (!updates.length) {
    throw createHttpError(400, 'Provide at least one project field to update');
  }

  params.push(context.id);
  await pool.query(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`, params);

  await recordActivity({
    team_id: context.team_id,
    project_id: context.id,
    actor_id: actorId,
    action_type: 'PROJECT_UPDATED',
    entity_type: 'project',
    description: `Updated project "${context.name}"`,
  });

  return getProjectById(context.id, actorId);
}

async function assignProjectMember(projectId, actorId, { user_id }) {
  const context = await getProjectAccessContext(projectId, actorId);
  if (!canManageProject(context)) {
    throw createHttpError(403, 'Insufficient permissions to assign project members');
  }

  const validTargetUserId = requirePositiveInt(user_id, 'user_id');

  const [teamMemberRows] = await pool.query(
    `SELECT tm.user_id, u.full_name
     FROM team_members tm
     JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = ? AND tm.user_id = ?
     LIMIT 1`,
    [context.team_id, validTargetUserId]
  );

  if (!teamMemberRows.length) {
    throw createHttpError(
      400,
      'User must be a member of the parent team before being assigned to this project'
    );
  }

  await pool.query(
    `INSERT IGNORE INTO project_members (project_id, user_id)
     VALUES (?, ?)`,
    [context.id, validTargetUserId]
  );

  await recordActivity({
    team_id: context.team_id,
    project_id: context.id,
    actor_id: actorId,
    action_type: 'PROJECT_MEMBER_ASSIGNED',
    entity_type: 'project',
    description: `Assigned ${teamMemberRows[0].full_name} to "${context.name}"`,
    metadata: { assigned_user_id: validTargetUserId },
  });

  return getProjectById(context.id, actorId);
}

async function removeProjectMember(projectId, targetUserId, actorId) {
  const context = await getProjectAccessContext(projectId, actorId);
  const validTargetUserId = requirePositiveInt(targetUserId, 'userId');

  if (!canManageProject(context) && actorId !== validTargetUserId) {
    throw createHttpError(403, 'Insufficient permissions to remove project members');
  }

  const [existing] = await pool.query(
    `SELECT pm.id, u.full_name
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.project_id = ? AND pm.user_id = ?
     LIMIT 1`,
    [context.id, validTargetUserId]
  );

  if (!existing.length) {
    throw createHttpError(404, 'Project member assignment not found');
  }

  await pool.query('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', [
    context.id,
    validTargetUserId,
  ]);

  await recordActivity({
    team_id: context.team_id,
    project_id: context.id,
    actor_id: actorId,
    action_type: 'PROJECT_MEMBER_REMOVED',
    entity_type: 'project',
    description: `Removed ${existing[0].full_name} from project "${context.name}"`,
    metadata: { removed_user_id: validTargetUserId },
  });

  return { removedUserId: validTargetUserId, projectId: context.id };
}

module.exports = {
  getProjectAccessContext,
  canManageProject,
  createProject,
  listTeamProjects,
  getProjectById,
  updateProject,
  assignProjectMember,
  removeProjectMember,
};


