const { pool } = require('../config/db');
const { createHttpError, requirePositiveInt } = require('../utils/validators');
const { getProjectAccessContext } = require('./project.service');

async function listTeamActivity(teamId, userId, { project_id, limit = 30 } = {}) {
  const validTeamId = requirePositiveInt(teamId, 'teamId');

  const [membership] = await pool.query(
    'SELECT role FROM team_members WHERE team_id = ? AND user_id = ? LIMIT 1',
    [validTeamId, userId]
  );
  if (!membership.length) {
    throw createHttpError(403, 'You are not a member of this team');
  }

  const parsedLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 30, 1), 100);
  const conditions = ['al.team_id = ?'];
  const params = [validTeamId];

  if (project_id !== undefined && project_id !== '') {
    const validProjectId = requirePositiveInt(project_id, 'project_id');
    conditions.push('al.project_id = ?');
    params.push(validProjectId);
  }

  params.push(parsedLimit);

  const [logs] = await pool.query(
    `SELECT
       al.id,
       al.team_id,
       al.project_id,
       al.task_id,
       al.actor_id,
       actor.full_name AS actor_name,
       p.name AS project_name,
       t.title AS task_title,
       al.action_type,
       al.entity_type,
       al.description,
       al.metadata_json,
       al.created_at
     FROM activity_logs al
     LEFT JOIN users actor ON actor.id = al.actor_id
     LEFT JOIN projects p ON p.id = al.project_id
     LEFT JOIN tasks t ON t.id = al.task_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT ?`,
    params
  );

  return logs;
}

async function getProjectSummary(projectId, userId) {
  const context = await getProjectAccessContext(projectId, userId);

  const [statusRows] = await pool.query(
    `SELECT status, COUNT(*) AS count
     FROM tasks
     WHERE project_id = ?
     GROUP BY status`,
    [context.id]
  );

  const [priorityRows] = await pool.query(
    `SELECT priority, COUNT(*) AS count
     FROM tasks
     WHERE project_id = ?
     GROUP BY priority`,
    [context.id]
  );

  const [assignmentRows] = await pool.query(
    `SELECT
       COUNT(*) AS total_tasks,
       SUM(CASE WHEN assigned_to IS NOT NULL THEN 1 ELSE 0 END) AS assigned_tasks,
       SUM(CASE WHEN assigned_to IS NULL THEN 1 ELSE 0 END) AS unassigned_tasks
     FROM tasks
     WHERE project_id = ?`,
    [context.id]
  );

  const [recentActivity] = await pool.query(
    `SELECT
       al.id,
       al.actor_id,
       actor.full_name AS actor_name,
       al.task_id,
       al.action_type,
       al.description,
       al.created_at
     FROM activity_logs al
     LEFT JOIN users actor ON actor.id = al.actor_id
     WHERE al.project_id = ?
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT 10`,
    [context.id]
  );

  const byStatus = { todo: 0, in_progress: 0, review: 0, done: 0 };
  for (const row of statusRows) {
    byStatus[row.status] = Number(row.count);
  }

  const byPriority = { low: 0, medium: 0, high: 0, urgent: 0 };
  for (const row of priorityRows) {
    byPriority[row.priority] = Number(row.count);
  }

  const counts = assignmentRows[0] || {
    total_tasks: 0,
    assigned_tasks: 0,
    unassigned_tasks: 0,
  };

  return {
    project_id: context.id,
    project_name: context.name,
    project_status: context.status,
    total_tasks: Number(counts.total_tasks),
    assigned_tasks: Number(counts.assigned_tasks),
    unassigned_tasks: Number(counts.unassigned_tasks),
    by_status: byStatus,
    by_priority: byPriority,
    recent_activity: recentActivity,
  };
}

module.exports = {
  listTeamActivity,
  getProjectSummary,
};
