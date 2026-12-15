const express = require('express');
const taskController = require('../controllers/task.controller');
const { authenticateToken } = require('../middlewares/auth.middleware');

const router = express.Router();

router.use(authenticateToken);

router.post('/projects/:projectId/tasks', taskController.create);
router.get('/projects/:projectId/tasks', taskController.listByProject);

router.get('/tasks/:taskId', taskController.getOne);
router.patch('/tasks/:taskId', taskController.update);
router.delete('/tasks/:taskId', taskController.remove);

module.exports = router;
