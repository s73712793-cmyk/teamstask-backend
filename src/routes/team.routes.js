const express = require('express');
const teamController = require('../controllers/team.controller');
const { authenticateToken, authorizeTeamRole } = require('../middlewares/auth.middleware');

const router = express.Router();

router.use(authenticateToken);

router.post('/teams', teamController.create);
router.get('/teams', teamController.listMine);
router.get('/teams/:teamId', authorizeTeamRole([]), teamController.getOne);
router.patch('/teams/:teamId', authorizeTeamRole(['Admin', 'Team Leader']), teamController.update);

router.post(
  '/teams/:teamId/members',
  authorizeTeamRole(['Admin', 'Team Leader']),
  teamController.addMember
);
router.patch(
  '/teams/:teamId/members/:userId',
  authorizeTeamRole(['Admin']),
  teamController.updateMemberRole
);
router.delete(
  '/teams/:teamId/members/:userId',
  authorizeTeamRole([]),
  teamController.removeMember
);

module.exports = router;
