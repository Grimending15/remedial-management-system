require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function getUniqueIndexes(table) {
  const [rows] = await sequelize.query(`SHOW INDEX FROM \`${table}\``);
  const indexes = new Map();
  for (const row of rows) {
    if (Number(row.Non_unique) !== 0 || row.Key_name === 'PRIMARY') continue;
    const fields = indexes.get(row.Key_name) || [];
    fields[Number(row.Seq_in_index) - 1] = row.Column_name;
    indexes.set(row.Key_name, fields);
  }
  return indexes;
}

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    const columns = await queryInterface.describeTable('class_teacher_assignments');
    if (!columns.academic_year_id) {
      await queryInterface.addColumn('class_teacher_assignments', 'academic_year_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
    }

    await sequelize.query(
      `UPDATE class_teacher_assignments AS assignments
       JOIN academic_years AS years ON years.is_current = 1
       SET assignments.academic_year_id = years.id
       WHERE assignments.academic_year_id IS NULL`
    );

    let indexes = await getUniqueIndexes('class_teacher_assignments');
    const expected = [
      ['uniq_class_teacher_year_user', ['user_id', 'academic_year_id']],
      ['uniq_class_teacher_year_stream', ['stream_id', 'academic_year_id']],
    ];
    for (const [name, fields] of expected) {
      const exists = [...indexes.values()].some(
        (indexFields) => indexFields.join(',') === fields.join(',')
      );
      if (!exists) {
        await queryInterface.addIndex('class_teacher_assignments', fields, {
          unique: true,
          name,
        });
        indexes = await getUniqueIndexes('class_teacher_assignments');
      }
    }

    const obsoleteAssignmentIndexes = [
      ['user_id'],
      ['stream_id'],
      ['user_id', 'stream_id'],
      ['stream_id', 'user_id'],
    ];
    for (const [name, fields] of indexes) {
      if (obsoleteAssignmentIndexes.some(
        (obsoleteFields) => obsoleteFields.join(',') === fields.join(',')
      )) {
        await queryInterface.removeIndex('class_teacher_assignments', name);
      }
    }

    console.log('Made class teacher assignments academic-year specific.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to make class teacher assignments year-specific:', error);
  process.exitCode = 1;
});
