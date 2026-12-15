const { checkSystemHealth } = require('../services/health.service');

async function getHealth(req, res, next) {
  try {
    const healthData = await checkSystemHealth();
    res.status(200).json({
      success: true,
      message: 'API and MySQL connection are healthy',
      data: healthData,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getHealth,
};