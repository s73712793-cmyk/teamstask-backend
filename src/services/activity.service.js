const { pool } = require('../config/db');

async function recordActivity(
  {
    team_id = null,
    project_id = null,
    task_id = null,
    actor_id,
    action_type,
    entity_type,
    description,
    metadata = null,
  },
  connection = null
) {
  const executor = connection || pool;
  await executor.query(
    `INSERT INTO activity_logs
      (team_id, project_id, task_id, actor_id, action_type, entity_type, description, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      team_id,
      project_id,
      task_id,
      actor_id,
      action_type,
      entity_type,
      description,
      metadata ? JSON.stringify(metadata) : null,
    ]
  );
}

module.exports = {
  recordActivity,
};
