const teamService = require('../services/team.service');

async function create(req, res, next) {
  try {
    const team = await teamService.createTeam(req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Team created successfully',
      data: { team },
    });
  } catch (error) {
    next(error);
  }
}

async function listMine(req, res, next) {
  try {
    const teams = await teamService.listUserTeams(req.user.id);
    res.status(200).json({
      success: true,
      message: 'Teams retrieved successfully',
      data: { teams },
    });
  } catch (error) {
    next(error);
  }
}

async function getOne(req, res, next) {
  try {
    const team = await teamService.getTeamById(req.params.teamId, req.user.id);
    res.status(200).json({
      success: true,
      message: 'Team details retrieved successfully',
      data: { team },
    });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const team = await teamService.updateTeam(req.params.teamId, req.user.id, req.body);
    res.status(200).json({
      success: true,
      message: 'Team updated successfully',
      data: { team },
    });
  } catch (error) {
    next(error);
  }
}

async function addMember(req, res, next) {
  try {
    const team = await teamService.addTeamMember(
      req.params.teamId,
      req.user.id,
      req.teamMembership.role,
      req.body
    );
    res.status(201).json({
      success: true,
      message: 'Team member added successfully',
      data: { team },
    });
  } catch (error) {
    next(error);
  }
}

async function updateMemberRole(req, res, next) {
  try {
    const team = await teamService.updateTeamMemberRole(
      req.params.teamId,
      req.params.userId,
      req.user.id,
      req.body
    );
    res.status(200).json({
      success: true,
      message: 'Member role updated successfully',
      data: { team },
    });
  } catch (error) {
    next(error);
  }
}

async function removeMember(req, res, next) {
  try {
    const result = await teamService.removeTeamMember(
      req.params.teamId,
      req.params.userId,
      req.user.id,
      req.teamMembership.role
    );
    res.status(200).json({
      success: true,
      message: 'Team member removed successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  create,
  listMine,
  getOne,
  update,
  addMember,
  updateMemberRole,
  removeMember,
};
