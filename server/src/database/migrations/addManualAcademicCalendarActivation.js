require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    const [yearColumns, termColumns] = await Promise.all([
      queryInterface.describeTable('academic_years'),
      queryInterface.describeTable('terms'),
    ]);

    if (!yearColumns.is_manually_current) {
      await queryInterface.addColumn('academic_years', 'is_manually_current', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
    }
    if (!termColumns.is_manually_current) {
      await queryInterface.addColumn('terms', 'is_manually_current', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
    }

    console.log('Manual academic calendar activation is ready.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add manual academic calendar activation:', error);
  process.exitCode = 1;
});
