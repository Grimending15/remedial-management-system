require('dotenv').config();
const app = require('./app');
const { testConnection } = require('./config/db');
const { startLessonReminders } = require('./domains/remedial/reminderService');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  try {
    await testConnection();
    console.log('MySQL connection established.');
  } catch (err) {
    console.warn('Warning: MySQL connection check failed at startup:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`Remedial Management API listening on http://localhost:${PORT}`);
    startLessonReminders();
  });
}

startServer();
