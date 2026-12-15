const activityQueryService = require('../services/activityQuery.service');

async function teamActivity(req, res, next) {
  try {
    const logs = await activityQueryService.listTeamActivity(
      req.params.teamId,
      req.user.id,
      req.query
    );
    res.status(200).json({
      success: true,
      message: 'Team activity retrieved successfully',
      data: { activity: logs },
    });
  } catch (error) {
    next(error);
  }
}

async function projectSummary(req, res, next) {
  try {
    const summary = await activityQueryService.getProjectSummary(
      req.params.projectId,
      req.user.id
    );
    res.status(200).json({
      success: true,
      message: 'Project summary retrieved successfully',
      data: { summary },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  teamActivity,
  projectSummary,
};
