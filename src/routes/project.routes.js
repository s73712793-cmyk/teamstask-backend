const express = require('express');
const projectController = require('../controllers/project.controller');
const { authenticateToken, authorizeTeamRole } = require('../middlewares/auth.middleware');

const router = express.Router();

router.use(authenticateToken);

router.post(
  '/teams/:teamId/projects',
  authorizeTeamRole(['Admin', 'Team Leader']),
  projectController.create
);
router.get('/teams/:teamId/projects', authorizeTeamRole([]), projectController.listByTeam);

router.get('/projects/:projectId', projectController.getOne);
router.patch('/projects/:projectId', projectController.update);
router.post('/projects/:projectId/members', projectController.addMember);
router.delete('/projects/:projectId/members/:userId', projectController.removeMember);

module.exports = router;
