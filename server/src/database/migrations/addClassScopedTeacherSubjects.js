require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    let columns = await queryInterface.describeTable('teacher_subject_assignments');
    if (!columns.grade_level_id) {
      await queryInterface.addColumn('teacher_subject_assignments', 'grade_level_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
    }

    await sequelize.query(
      `UPDATE teacher_subject_assignments AS assignments
       INNER JOIN streams ON streams.id = assignments.stream_id
       SET assignments.grade_level_id = streams.grade_level_id
       WHERE assignments.grade_level_id IS NULL`
    );

    columns = await queryInterface.describeTable('teacher_subject_assignments');
    if (!columns.teacher_subject_stream_key) {
      await sequelize.query(
        `ALTER TABLE teacher_subject_assignments
         ADD COLUMN teacher_subject_stream_key INT
         GENERATED ALWAYS AS (IFNULL(stream_id, 0)) STORED`
      );
    }

    const indexes = await queryInterface.showIndex('teacher_subject_assignments');
    const uniqueIndexName = columns.term_id
      ? 'uniq_teacher_subject_class_term'
      : 'uniq_teacher_subject_class_scope';
    const uniqueIndexFields = [
      'teacher_id',
      'subject_id',
      'section_id',
      'grade_level_id',
      'teacher_subject_stream_key',
      'academic_year_id',
      ...(columns.term_id ? ['term_id'] : []),
    ];
    if (!indexes.some((index) => index.name === uniqueIndexName)) {
      await queryInterface.addIndex(
        'teacher_subject_assignments',
        uniqueIndexFields,
        { unique: true, name: uniqueIndexName }
      );
    }
    if (!indexes.some((index) => index.name === 'idx_teacher_subject_grade_year')) {
      await queryInterface.addIndex(
        'teacher_subject_assignments',
        ['grade_level_id', 'subject_id', 'academic_year_id'],
        { name: 'idx_teacher_subject_grade_year' }
      );
    }

    await sequelize.query(
      `INSERT INTO permissions (code, module, description)
       VALUES
         ('teacher_subjects.view', 'academics', 'View teacher-to-subject assignments in assigned classes and streams'),
         ('teacher_subjects.manage', 'academics', 'Assign teachers to subjects in assigned classes and streams')
       ON DUPLICATE KEY UPDATE module = VALUES(module), description = VALUES(description)`
    );
    await sequelize.query(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id)
       SELECT roles.id, permissions.id
       FROM roles
       CROSS JOIN permissions
       WHERE roles.slug IN ('admin', 'academic_chair')
         AND permissions.code IN ('teacher_subjects.view', 'teacher_subjects.manage')`
    );

    console.log('Class-scoped teacher-subject assignments are ready; legacy rows were retained.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add class-scoped teacher-subject assignments:', error);
  process.exitCode = 1;
});
