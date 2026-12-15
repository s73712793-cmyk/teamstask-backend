const express = require('express');
const activityController = require('../controllers/activity.controller');
const { authenticateToken, authorizeTeamRole } = require('../middlewares/auth.middleware');

const router = express.Router();

router.use(authenticateToken);

router.get('/teams/:teamId/activity', authorizeTeamRole([]), activityController.teamActivity);
router.get('/projects/:projectId/summary', activityController.projectSummary);

module.exports = router;
