const { sequelize } = require('../../config/db');

// Lessons now run Monday to Sunday, so allow SUN in the day enums.
async function migrate() {
  try {
    await sequelize.query(
      `ALTER TABLE timetable_sessions MODIFY day_of_week ENUM('MON','TUE','WED','THU','FRI','SAT','SUN') NOT NULL`
    );
    await sequelize.query(
      `ALTER TABLE timetable_slots MODIFY day_of_week ENUM('MON','TUE','WED','THU','FRI','SAT','SUN') NOT NULL`
    );
    console.log('Added SUN to timetable days.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add SUN to timetable days:', error);
  process.exitCode = 1;
});
