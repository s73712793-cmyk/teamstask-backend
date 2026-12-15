const { pool } = require('../config/db');
const { createHttpError, requirePositiveInt } = require('../utils/validators');
const { recordActivity } = require('./activity.service');
const { getProjectAccessContext } = require('./project.service');

const VALID_TASK_STATUSES = ['todo', 'in_progress', 'review', 'done'];
const VALID_TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'];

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

async function ensureTeamMemberExists(teamId, userId) {
  const [rows] = await pool.query(
    `SELECT tm.user_id, u.full_name
     FROM team_members tm
     JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = ? AND tm.user_id = ?
     LIMIT 1`,
    [teamId, userId]
  );

  if (!rows.length) {
    throw createHttpError(400, 'Assigned user must be a member of the project team');
  }

  return rows[0];
}

async function getTaskWithAccess(taskId, userId) {
  const validTaskId = requirePositiveInt(taskId, 'taskId');

  const [rows] = await pool.query(
    `SELECT
       t.*,
       p.team_id,
       p.name AS project_name,
       tm.role AS team_role,
       assignee.full_name AS assigned_to_name,
       creator.full_name AS created_by_name
     FROM tasks t
     JOIN projects p ON p.id = t.project_id
     JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = ?
     LEFT JOIN users assignee ON assignee.id = t.assigned_to
     LEFT JOIN users creator ON creator.id = t.created_by
     WHERE t.id = ?
     LIMIT 1`,
    [userId, validTaskId]
  );

  if (!rows.length) {
    throw createHttpError(404, 'Task not found or access denied');
  }

  return rows[0];
}

async function createTask(
  projectId,
  actorId,
  { title, description, status = 'todo', priority = 'medium', due_date, assigned_to = null }
) {
  const context = await getProjectAccessContext(projectId, actorId);

  if (!title || typeof title !== 'string' || title.trim().length < 2) {
    throw createHttpError(400, 'Task title is required and must be at least 2 characters');
  }

  const normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
  if (!VALID_TASK_STATUSES.includes(normalizedStatus)) {
    throw createHttpError(
      400,
      `Invalid status. Allowed values: ${VALID_TASK_STATUSES.join(', ')}`
    );
  }

  const normalizedPriority =
    typeof priority === 'string' ? priority.trim().toLowerCase() : '';
  if (!VALID_TASK_PRIORITIES.includes(normalizedPriority)) {
    throw createHttpError(
      400,
      `Invalid priority. Allowed values: ${VALID_TASK_PRIORITIES.join(', ')}`
    );
  }

  const normalizedDueDate = normalizeDate(due_date, 'due_date');
  let validAssigneeId = null;
  let assigneeName = null;

  if (assigned_to !== undefined && assigned_to !== null && assigned_to !== '') {
    validAssigneeId = requirePositiveInt(assigned_to, 'assigned_to');
    const assigneeRow = await ensureTeamMemberExists(context.team_id, validAssigneeId);
    assigneeName = assigneeRow.full_name;
  }

  const trimmedTitle = title.trim();
  const trimmedDesc = description ? String(description).trim() : null;

  const [result] = await pool.query(
    `INSERT INTO tasks
      (project_id, title, description, status, priority, due_date, assigned_to, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      context.id,
      trimmedTitle,
      trimmedDesc,
      normalizedStatus,
      normalizedPriority,
      normalizedDueDate,
      validAssigneeId,
      actorId,
    ]
  );

  const taskId = result.insertId;

  await recordActivity({
    team_id: context.team_id,
    project_id: context.id,
    task_id: taskId,
    actor_id: actorId,
    action_type: 'TASK_CREATED',
    entity_type: 'task',
    description: assigneeName
      ? `Created task "${trimmedTitle}" and assigned to ${assigneeName}`
      : `Created task "${trimmedTitle}"`,
    metadata: {
      status: normalizedStatus,
      priority: normalizedPriority,
      assigned_to: validAssigneeId,
    },
  });

  return getTaskWithAccess(taskId, actorId);
}

async function listProjectTasks(projectId, userId, filters = {}) {
  const context = await getProjectAccessContext(projectId, userId);

  const conditions = ['t.project_id = ?'];
  const params = [context.id];

  if (filters.status) {
    const normalizedStatus = String(filters.status).trim().toLowerCase();
    if (!VALID_TASK_STATUSES.includes(normalizedStatus)) {
      throw createHttpError(
        400,
        `Invalid status filter. Allowed: ${VALID_TASK_STATUSES.join(', ')}`
      );
    }
    conditions.push('t.status = ?');
    params.push(normalizedStatus);
  }

  if (filters.priority) {
    const normalizedPriority = String(filters.priority).trim().toLowerCase();
    if (!VALID_TASK_PRIORITIES.includes(normalizedPriority)) {
      throw createHttpError(
        400,
        `Invalid priority filter. Allowed: ${VALID_TASK_PRIORITIES.join(', ')}`
      );
    }
    conditions.push('t.priority = ?');
    params.push(normalizedPriority);
  }

  if (filters.assigned_to !== undefined && filters.assigned_to !== '') {
    const validAssigneeId = requirePositiveInt(filters.assigned_to, 'assigned_to');
    conditions.push('t.assigned_to = ?');
    params.push(validAssigneeId);
  }

  if (filters.search && String(filters.search).trim()) {
    const term = `%${String(filters.search).trim()}%`;
    conditions.push('(t.title LIKE ? OR t.description LIKE ?)');
    params.push(term, term);
  }

  const [tasks] = await pool.query(
    `SELECT
       t.*,
       assignee.full_name AS assigned_to_name,
       creator.full_name AS created_by_name
     FROM tasks t
     LEFT JOIN users assignee ON assignee.id = t.assigned_to
     LEFT JOIN users creator ON creator.id = t.created_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY FIELD(t.priority, 'urgent', 'high', 'medium', 'low'), t.created_at DESC`,
    params
  );

  return tasks;
}

async function getTaskById(taskId, userId) {
  return getTaskWithAccess(taskId, userId);
}

async function updateTask(
  taskId,
  actorId,
  { title, description, status, priority, due_date, assigned_to }
) {
  const existing = await getTaskWithAccess(taskId, actorId);
  const updates = [];
  const params = [];
  const changes = [];
  let normalizedStatus = null;

  if (title !== undefined) {
    if (typeof title !== 'string' || title.trim().length < 2) {
      throw createHttpError(400, 'Task title must be at least 2 characters');
    }
    updates.push('title = ?');
    params.push(title.trim());
    changes.push('title');
  }

  if (description !== undefined) {
    updates.push('description = ?');
    params.push(description ? String(description).trim() : null);
    changes.push('description');
  }

  if (status !== undefined) {
    normalizedStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    if (!VALID_TASK_STATUSES.includes(normalizedStatus)) {
      throw createHttpError(
        400,
        `Invalid status. Allowed values: ${VALID_TASK_STATUSES.join(', ')}`
      );
    }
    updates.push('status = ?');
    params.push(normalizedStatus);
    if (normalizedStatus !== existing.status) {
      changes.push(`status (${existing.status} -> ${normalizedStatus})`);
    }
  }

  if (priority !== undefined) {
    const normalizedPriority =
      typeof priority === 'string' ? priority.trim().toLowerCase() : '';
    if (!VALID_TASK_PRIORITIES.includes(normalizedPriority)) {
      throw createHttpError(
        400,
        `Invalid priority. Allowed values: ${VALID_TASK_PRIORITIES.join(', ')}`
      );
    }
    updates.push('priority = ?');
    params.push(normalizedPriority);
    if (normalizedPriority !== existing.priority) {
      changes.push(`priority (${existing.priority} -> ${normalizedPriority})`);
    }
  }

  if (due_date !== undefined) {
    updates.push('due_date = ?');
    params.push(normalizeDate(due_date, 'due_date'));
    changes.push('due_date');
  }

  if (assigned_to !== undefined) {
    if (assigned_to === null || assigned_to === '') {
      updates.push('assigned_to = NULL');
      changes.push('unassigned');
    } else {
      const validAssigneeId = requirePositiveInt(assigned_to, 'assigned_to');
      const assigneeRow = await ensureTeamMemberExists(existing.team_id, validAssigneeId);
      updates.push('assigned_to = ?');
      params.push(validAssigneeId);
      changes.push(`assigned_to (${assigneeRow.full_name})`);
    }
  }

  if (!updates.length) {
    throw createHttpError(400, 'Provide at least one task field to update');
  }

  params.push(existing.id);
  await pool.query(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`, params);

  const actionType =
    normalizedStatus !== null && normalizedStatus !== existing.status
      ? 'TASK_STATUS_CHANGED'
      : assigned_to !== undefined
        ? 'TASK_ASSIGNED'
        : 'TASK_UPDATED';

  await recordActivity({
    team_id: existing.team_id,
    project_id: existing.project_id,
    task_id: existing.id,
    actor_id: actorId,
    action_type: actionType,
    entity_type: 'task',
    description: `Updated task "${existing.title}"${changes.length ? `: ${changes.join(', ')}` : ''}`,
  });

  return getTaskWithAccess(existing.id, actorId);
}

async function deleteTask(taskId, actorId) {
  const existing = await getTaskWithAccess(taskId, actorId);

  const canDelete =
    existing.team_role === 'Admin' ||
    existing.team_role === 'Team Leader' ||
    existing.created_by === actorId;

  if (!canDelete) {
    throw createHttpError(403, 'Insufficient permissions to delete this task');
  }

  await pool.query('DELETE FROM tasks WHERE id = ?', [existing.id]);

  await recordActivity({
    team_id: existing.team_id,
    project_id: existing.project_id,
    actor_id: actorId,
    action_type: 'TASK_DELETED',
    entity_type: 'task',
    description: `Deleted task "${existing.title}"`,
    metadata: { deleted_task_id: existing.id },
  });

  return { deletedTaskId: existing.id, projectId: existing.project_id };
}

module.exports = {
  createTask,
  listProjectTasks,
  getTaskById,
  updateTask,
  deleteTask,
};
