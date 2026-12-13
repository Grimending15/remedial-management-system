require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function ensureColumn(queryInterface, tableName, columnName, definition) {
  const columns = await queryInterface.describeTable(tableName);
  if (!columns[columnName]) {
    await queryInterface.addColumn(tableName, columnName, definition);
  }
}

async function ensureIndex(queryInterface, tableName, fields, options = {}) {
  const indexes = await queryInterface.showIndex(tableName);
  const exists = indexes.some(
    (index) =>
      index.fields.map((field) => field.attribute).join(',') === fields.join(',') &&
      (!options.unique || index.unique)
  );
  if (!exists) await queryInterface.addIndex(tableName, fields, options);
}

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    await ensureColumn(queryInterface, 'teacher_subject_assignments', 'stream_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });

    const indexes = await queryInterface.showIndex('teacher_subject_assignments');
    const legacyUniqueIndex = indexes.find((index) =>
      index.name === 'uniq_teacher_subject_section_year' ||
      index.fields.map((field) => field.attribute).join(',') ===
        'teacher_id,subject_id,section_id,academic_year_id'
    );
    if (legacyUniqueIndex) {
      await queryInterface.removeIndex('teacher_subject_assignments', legacyUniqueIndex.name);
    }

    await ensureIndex(
      queryInterface,
      'teacher_subject_assignments',
      ['teacher_id', 'subject_id', 'section_id', 'stream_id', 'academic_year_id'],
      { unique: true, name: 'uniq_teacher_subject_stream_year' }
    );
    await ensureIndex(
      queryInterface,
      'teacher_subject_assignments',
      ['subject_id', 'section_id', 'stream_id', 'academic_year_id'],
      { name: 'idx_teacher_subject_stream_year' }
    );

    console.log('Stream-scoped teacher assignments are ready; legacy section-wide assignments remain archived.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to scope teacher-subject assignments to streams:', error);
  process.exitCode = 1;
});
