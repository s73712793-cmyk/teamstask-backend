const { pool } = require('../config/db');

async function checkSystemHealth() {
  const [rows] = await pool.query('SELECT DATABASE() AS dbName, NOW() AS serverTime');
  return {
    status: 'ok',
    service: 'teamstask-backend',
    database: rows[0]?.dbName || process.env.DB_NAME,
    dbServerTime: rows[0]?.serverTime,
  };
}

module.exports = {
  checkSystemHealth,
};