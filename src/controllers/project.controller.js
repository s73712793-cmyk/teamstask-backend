const projectService = require('../services/project.service');

async function create(req, res, next) {
  try {
    const project = await projectService.createProject(req.params.teamId, req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Project created successfully',
      data: { project },
    });
  } catch (error) {
    next(error);
  }
}

async function listByTeam(req, res, next) {
  try {
    const projects = await projectService.listTeamProjects(req.params.teamId, req.user.id);
    res.status(200).json({
      success: true,
      message: 'Projects retrieved successfully',
      data: { projects },
    });
  } catch (error) {
    next(error);
  }
}

async function getOne(req, res, next) {
  try {
    const project = await projectService.getProjectById(req.params.projectId, req.user.id);
    res.status(200).json({
      success: true,
      message: 'Project details retrieved successfully',
      data: { project },
    });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const project = await projectService.updateProject(
      req.params.projectId,
      req.user.id,
      req.body
    );
    res.status(200).json({
      success: true,
      message: 'Project updated successfully',
      data: { project },
    });
  } catch (error) {
    next(error);
  }
}

async function addMember(req, res, next) {
  try {
    const project = await projectService.assignProjectMember(
      req.params.projectId,
      req.user.id,
      req.body
    );
    res.status(201).json({
      success: true,
      message: 'Project member assigned successfully',
      data: { project },
    });
  } catch (error) {
    next(error);
  }
}

async function removeMember(req, res, next) {
  try {
    const result = await projectService.removeProjectMember(
      req.params.projectId,
      req.params.userId,
      req.user.id
    );
    res.status(200).json({
      success: true,
      message: 'Project member removed successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  create,
  listByTeam,
  getOne,
  update,
  addMember,
  removeMember,
};
