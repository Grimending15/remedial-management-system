require('dotenv').config();
const { sequelize } = require('../../config/db');

async function migrate() {
  try {
    const [columns] = await sequelize.query(
      `SELECT COUNT(*) AS column_count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'users'
         AND column_name = 'must_change_password'`
    );

    if (Number(columns[0].column_count) === 0) {
      await sequelize.query(
        'ALTER TABLE `users` ADD COLUMN `must_change_password` TINYINT(1) NOT NULL DEFAULT 0 AFTER `password_hash`'
      );
      console.log('Added users.must_change_password.');
    } else {
      console.log('users.must_change_password already exists.');
    }
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add users.must_change_password:', error);
  process.exitCode = 1;
});
