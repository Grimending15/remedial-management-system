require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    const [yearsWithoutTerms] = await sequelize.query(
      `SELECT COUNT(*) AS count
       FROM teacher_subject_assignments AS assignments
       WHERE NOT EXISTS (
         SELECT 1
         FROM terms
         WHERE terms.academic_year_id = assignments.academic_year_id
       )`
    );
    if (Number(yearsWithoutTerms[0]?.count || 0) > 0) {
      throw new Error(
        'Teacher-subject assignments cannot be term-scoped because one or more academic years have no terms.'
      );
    }

    let columns = await queryInterface.describeTable('teacher_subject_assignments');
    if (!columns.term_id) {
      await queryInterface.addColumn('teacher_subject_assignments', 'term_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
    }

    const indexes = await queryInterface.showIndex('teacher_subject_assignments');
    const termScopedUniqueIndex = 'uniq_teacher_subject_class_term';
    const termScopedUniqueFields = [
      'teacher_id',
      'subject_id',
      'section_id',
      'grade_level_id',
      'teacher_subject_stream_key',
      'academic_year_id',
      'term_id',
    ];
    if (!indexes.some((index) => index.name === termScopedUniqueIndex)) {
      await queryInterface.addIndex(
        'teacher_subject_assignments',
        termScopedUniqueFields,
        { unique: true, name: termScopedUniqueIndex }
      );
    }

    const oldUniqueIndexes = indexes.filter((index) => {
      const fields = index.fields.map((field) => field.attribute);
      return index.unique &&
        fields.includes('teacher_id') &&
        fields.includes('subject_id') &&
        fields.includes('academic_year_id') &&
        !fields.includes('term_id') &&
        index.name !== 'PRIMARY';
    });
    for (const index of oldUniqueIndexes) {
      await queryInterface.removeIndex('teacher_subject_assignments', index.name);
    }

    await sequelize.query(
      `UPDATE teacher_subject_assignments AS assignments
       INNER JOIN (
         SELECT academic_year_id, MIN(term_number) AS term_number
         FROM terms
         GROUP BY academic_year_id
       ) AS first_terms
         ON first_terms.academic_year_id = assignments.academic_year_id
       INNER JOIN terms
         ON terms.academic_year_id = first_terms.academic_year_id
        AND terms.term_number = first_terms.term_number
       SET assignments.term_id = terms.id
       WHERE assignments.term_id IS NULL`
    );

    const [unassignedRows] = await sequelize.query(
      `SELECT COUNT(*) AS count
       FROM teacher_subject_assignments
       WHERE term_id IS NULL`
    );
    if (Number(unassignedRows[0]?.count || 0) > 0) {
      throw new Error(
        'Teacher-subject assignments cannot be term-scoped because one or more academic years have no terms.'
      );
    }

    await sequelize.query(
      `INSERT INTO teacher_subject_assignments
        (teacher_id, subject_id, section_id, grade_level_id, stream_id, academic_year_id, term_id, created_at, updated_at)
       SELECT assignments.teacher_id,
         assignments.subject_id,
         assignments.section_id,
         assignments.grade_level_id,
         assignments.stream_id,
         assignments.academic_year_id,
         terms.id,
         CURRENT_TIMESTAMP,
         CURRENT_TIMESTAMP
       FROM teacher_subject_assignments AS assignments
       INNER JOIN terms ON terms.academic_year_id = assignments.academic_year_id
       LEFT JOIN teacher_subject_assignments AS existing
         ON existing.teacher_id = assignments.teacher_id
        AND existing.subject_id = assignments.subject_id
        AND existing.section_id = assignments.section_id
        AND existing.grade_level_id <=> assignments.grade_level_id
        AND existing.teacher_subject_stream_key = assignments.teacher_subject_stream_key
        AND existing.academic_year_id = assignments.academic_year_id
        AND existing.term_id = terms.id
       WHERE existing.id IS NULL`
    );

    await queryInterface.changeColumn('teacher_subject_assignments', 'term_id', {
      type: Sequelize.INTEGER,
      allowNull: false,
    });

    const currentIndexes = await queryInterface.showIndex('teacher_subject_assignments');
    if (!currentIndexes.some((index) => index.name === termScopedUniqueIndex)) {
      await queryInterface.addIndex(
        'teacher_subject_assignments',
        termScopedUniqueFields,
        { unique: true, name: termScopedUniqueIndex }
      );
    }
    if (!currentIndexes.some((index) => index.name === 'idx_teacher_subject_grade_year_term')) {
      await queryInterface.addIndex(
        'teacher_subject_assignments',
        ['grade_level_id', 'subject_id', 'academic_year_id', 'term_id'],
        { name: 'idx_teacher_subject_grade_year_term' }
      );
    }

    console.log('Teacher-subject assignments are now scoped to academic year and term.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to add term scope to teacher-subject assignments:', error);
  process.exitCode = 1;
});
