USE teamstask;

INSERT IGNORE INTO users (id, full_name, email, password_hash, job_title)
VALUES
  (1, 'Aarav Naik', 'aarav@teamstask.local', '$2b$10$placeholderhashforseeduser1only0000000000000000000000', 'Product Lead'),
  (2, 'Riya Kamat', 'riya@teamstask.local', '$2b$10$placeholderhashforseeduser2only0000000000000000000000', 'Frontend Engineer'),
  (3, 'Kabir Dessai', 'kabir@teamstask.local', '$2b$10$placeholderhashforseeduser3only0000000000000000000000', 'Backend Engineer');

INSERT IGNORE INTO teams (id, name, description, created_by)
VALUES
  (1, 'Core Product Team', 'Main product engineering and design team', 1);

INSERT IGNORE INTO team_members (team_id, user_id, role)
VALUES
  (1, 1, 'Admin'),
  (1, 2, 'Team Leader'),
  (1, 3, 'Member');

INSERT IGNORE INTO projects (id, team_id, name, description, status, start_date, due_date, created_by)
VALUES
  (1, 1, 'TeamSync v1 Launch', 'Core task board, deadlines, and dashboard rollout', 'active', '2026-12-01', '2026-12-31', 1);

INSERT IGNORE INTO project_members (project_id, user_id)
VALUES
  (1, 1),
  (1, 2),
  (1, 3);

INSERT IGNORE INTO tasks (id, project_id, title, description, status, priority, due_date, created_by, assigned_to)
VALUES
  (1, 1, 'Finalize API contract', 'Define REST endpoints for auth, projects, and tasks', 'done', 'high', '2026-12-10 18:00:00', 1, 3),
  (2, 1, 'Build sprint filter bar', 'Filter tasks by status, priority, and assignee', 'in_progress', 'medium', '2026-12-18 17:00:00', 2, 2);

INSERT IGNORE INTO activity_logs (team_id, project_id, task_id, actor_id, action_type, entity_type, description)
VALUES
  (1, 1, 1, 1, 'TASK_CREATED', 'task', 'Created task "Finalize API contract"');