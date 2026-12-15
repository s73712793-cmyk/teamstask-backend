const taskService = require('../services/task.service');

async function create(req, res, next) {
  try {
    const task = await taskService.createTask(req.params.projectId, req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Task created successfully',
      data: { task },
    });
  } catch (error) {
    next(error);
  }
}

async function listByProject(req, res, next) {
  try {
    const tasks = await taskService.listProjectTasks(
      req.params.projectId,
      req.user.id,
      req.query
    );
    res.status(200).json({
      success: true,
      message: 'Tasks retrieved successfully',
      data: { tasks },
    });
  } catch (error) {
    next(error);
  }
}

async function getOne(req, res, next) {
  try {
    const task = await taskService.getTaskById(req.params.taskId, req.user.id);
    res.status(200).json({
      success: true,
      message: 'Task retrieved successfully',
      data: { task },
    });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const task = await taskService.updateTask(req.params.taskId, req.user.id, req.body);
    res.status(200).json({
      success: true,
      message: 'Task updated successfully',
      data: { task },
    });
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const result = await taskService.deleteTask(req.params.taskId, req.user.id);
    res.status(200).json({
      success: true,
      message: 'Task deleted successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  create,
  listByProject,
  getOne,
  update,
  remove,
};
