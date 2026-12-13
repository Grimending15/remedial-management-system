const { sequelize } = require('../../config/db');

// Staff gender determines title (Mr./Mrs.). Also drop the activity-log
// last-seen column since the activity log feature has been removed.
async function migrate() {
  try {
    await sequelize.query(
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS gender ENUM('MALE','FEMALE') NOT NULL DEFAULT 'MALE' AFTER staff_number`
    );
    await sequelize.query(`ALTER TABLE users DROP COLUMN IF EXISTS activity_last_seen_id`);
    console.log('Added users.gender; dropped activity_last_seen_id.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to migrate users.gender:', error);
  process.exitCode = 1;
});
