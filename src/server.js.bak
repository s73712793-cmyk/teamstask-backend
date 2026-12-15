const app = require('./app');
const { verifyDatabaseConnection, pool } = require('./config/db');
require('dotenv').config();

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  try {
    await verifyDatabaseConnection();
    console.log(`Connected to MySQL database "${process.env.DB_NAME}"`);

    const server = app.listen(PORT, () => {
      console.log(`TeamSync backend running on http://localhost:${PORT}`);
    });

    const shutdown = async () => {
      console.log('\nShutting down server gracefully...');
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error('Failed to start server due to database connection error:', error.message);
    process.exit(1);
  }
}

startServer();