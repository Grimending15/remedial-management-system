require('dotenv').config();
const { sequelize, Sequelize } = require('../../config/db');

async function ensureTable(queryInterface, tableName, columns) {
  const tables = await queryInterface.showAllTables();
  if (!tables.some((table) => String(table).toLowerCase() === tableName)) {
    await queryInterface.createTable(tableName, columns);
  }
}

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

async function grantPermission(code, module, description, roleSlugs) {
  await sequelize.query(
    `INSERT INTO permissions (code, module, description)
     VALUES (:code, :module, :description)
     ON DUPLICATE KEY UPDATE module = VALUES(module), description = VALUES(description)`,
    { replacements: { code, module, description } }
  );
  const [[permission]] = await sequelize.query(
    'SELECT id FROM permissions WHERE code = :code',
    { replacements: { code } }
  );
  for (const slug of roleSlugs) {
    const [[role]] = await sequelize.query(
      'SELECT id FROM roles WHERE slug = :slug',
      { replacements: { slug } }
    );
    if (!role) continue;
    await sequelize.query(
      `INSERT IGNORE INTO role_permissions (role_id, permission_id)
       VALUES (:roleId, :permissionId)`,
      { replacements: { roleId: role.id, permissionId: permission.id } }
    );
  }
}

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  try {
    await ensureTable(queryInterface, 'timetable_sessions', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      academic_year_id: { type: Sequelize.INTEGER, allowNull: false },
      term_id: { type: Sequelize.INTEGER, allowNull: false },
      section_id: { type: Sequelize.INTEGER, allowNull: false },
      grade_level_id: { type: Sequelize.INTEGER, allowNull: false },
      stream_id: { type: Sequelize.INTEGER, allowNull: true },
      period_id: { type: Sequelize.INTEGER, allowNull: true },
      name: { type: Sequelize.STRING(100), allowNull: false },
      start_time: { type: Sequelize.TIME, allowNull: false },
      end_time: { type: Sequelize.TIME, allowNull: false },
      day_of_week: {
        type: Sequelize.ENUM('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'),
        allowNull: false,
      },
      schedule_type: {
        type: Sequelize.ENUM('BLOCK', 'STREAM'),
        allowNull: false,
        defaultValue: 'STREAM',
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
      },
    });
    await ensureIndex(
      queryInterface,
      'timetable_sessions',
      ['academic_year_id', 'term_id', 'grade_level_id', 'stream_id', 'day_of_week', 'start_time', 'end_time'],
      { unique: true, name: 'uniq_stream_session_period' }
    );

    await ensureColumn(queryInterface, 'timetable_slots', 'session_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await ensureColumn(queryInterface, 'timetable_slots', 'lesson_name', {
      type: Sequelize.STRING(120),
      allowNull: true,
    });
    await ensureColumn(queryInterface, 'timetable_slots', 'lesson_template_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.changeColumn('timetable_slots', 'stream_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.changeColumn('timetable_slots', 'period_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await ensureIndex(queryInterface, 'timetable_slots', ['session_id']);

    await ensureTable(queryInterface, 'lesson_templates', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      session_id: { type: Sequelize.INTEGER, allowNull: false },
      name: { type: Sequelize.STRING(120), allowNull: false },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
      },
    });
    await ensureIndex(queryInterface, 'lesson_templates', ['session_id']);
    await ensureIndex(queryInterface, 'timetable_slots', ['lesson_template_id']);

    await sequelize.query(
      `INSERT IGNORE INTO timetable_sessions
        (academic_year_id, term_id, section_id, grade_level_id, period_id, name,
         start_time, end_time, day_of_week, schedule_type, created_at, updated_at)
       SELECT DISTINCT slots.academic_year_id, slots.term_id, slots.section_id,
         slots.grade_level_id, slots.period_id, periods.name, periods.start_time,
         periods.end_time, slots.day_of_week, 'STREAM', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
       FROM timetable_slots AS slots
       JOIN periods ON periods.id = slots.period_id
       WHERE slots.session_id IS NULL`
    );
    await sequelize.query(
      `UPDATE timetable_slots AS slots
       JOIN timetable_sessions AS sessions
         ON sessions.academic_year_id = slots.academic_year_id
        AND sessions.term_id = slots.term_id
        AND sessions.section_id = slots.section_id
        AND sessions.grade_level_id = slots.grade_level_id
        AND sessions.period_id = slots.period_id
        AND sessions.day_of_week = slots.day_of_week
       SET slots.session_id = sessions.id
       WHERE slots.session_id IS NULL`
    );
    await sequelize.query(
      `UPDATE timetable_slots AS slots
       JOIN subjects ON subjects.id = slots.subject_id
       SET slots.lesson_name = subjects.name
       WHERE slots.lesson_name IS NULL OR slots.lesson_name = ''`
    );
    await sequelize.query(
      `INSERT INTO lesson_templates (session_id, name, created_at, updated_at)
       SELECT slots.session_id, COALESCE(NULLIF(slots.lesson_name, ''), subjects.name),
         CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
       FROM timetable_slots AS slots
       JOIN subjects ON subjects.id = slots.subject_id
       WHERE slots.session_id IS NOT NULL AND slots.lesson_template_id IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM lesson_templates AS existing
           WHERE existing.session_id = slots.session_id
             AND existing.name = COALESCE(NULLIF(slots.lesson_name, ''), subjects.name)
         )
       GROUP BY slots.session_id, COALESCE(NULLIF(slots.lesson_name, ''), subjects.name)`
    );
    await sequelize.query(
      `UPDATE timetable_slots AS slots
       JOIN subjects ON subjects.id = slots.subject_id
       JOIN lesson_templates AS plans
         ON plans.session_id = slots.session_id
        AND plans.name = COALESCE(NULLIF(slots.lesson_name, ''), subjects.name)
       SET slots.lesson_template_id = plans.id
       WHERE slots.session_id IS NOT NULL AND slots.lesson_template_id IS NULL`
    );

    await ensureTable(queryInterface, 'teacher_subject_assignments', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      teacher_id: { type: Sequelize.INTEGER, allowNull: false },
      subject_id: { type: Sequelize.INTEGER, allowNull: false },
      section_id: { type: Sequelize.INTEGER, allowNull: false },
      academic_year_id: { type: Sequelize.INTEGER, allowNull: false },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
      },
    });
    const teacherAssignmentColumns = await queryInterface.describeTable('teacher_subject_assignments');
    const streamScopedTeacherAssignments = Boolean(teacherAssignmentColumns.stream_id);
    await ensureIndex(
      queryInterface,
      'teacher_subject_assignments',
      streamScopedTeacherAssignments
        ? ['teacher_id', 'subject_id', 'section_id', 'stream_id', 'academic_year_id']
        : ['teacher_id', 'subject_id', 'section_id', 'academic_year_id'],
      {
        unique: true,
        name: streamScopedTeacherAssignments
          ? 'uniq_teacher_subject_stream_year'
          : 'uniq_teacher_subject_section_year',
      }
    );
    await ensureIndex(
      queryInterface,
      'teacher_subject_assignments',
      streamScopedTeacherAssignments
        ? ['subject_id', 'section_id', 'stream_id', 'academic_year_id']
        : ['subject_id', 'section_id', 'academic_year_id'],
      {
        name: streamScopedTeacherAssignments
          ? 'idx_teacher_subject_stream_year'
          : 'idx_teacher_subject_section_year',
      }
    );
    if (streamScopedTeacherAssignments) {
      await sequelize.query(
        `INSERT IGNORE INTO teacher_subject_assignments
          (teacher_id, subject_id, section_id, stream_id, academic_year_id, created_at, updated_at)
         SELECT DISTINCT teacher_id, subject_id, section_id, stream_id, academic_year_id,
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
         FROM timetable_slots
         WHERE stream_id IS NOT NULL
           AND teacher_id IS NOT NULL
           AND subject_id IS NOT NULL`
      );
    } else {
      await sequelize.query(
        `INSERT IGNORE INTO teacher_subject_assignments
          (teacher_id, subject_id, section_id, academic_year_id, created_at, updated_at)
         SELECT DISTINCT teacher_id, subject_id, section_id, academic_year_id,
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
         FROM timetable_slots
         WHERE teacher_id IS NOT NULL
           AND subject_id IS NOT NULL`
      );
    }

    await ensureTable(queryInterface, 'lesson_status_records', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      timetable_slot_id: { type: Sequelize.INTEGER, allowNull: false },
      scheduled_date: { type: Sequelize.DATEONLY, allowNull: false },
      status: {
        type: Sequelize.ENUM('ATTENDED', 'MISSED', 'MAKEUP'),
        allowNull: false,
      },
      makeup_for_id: { type: Sequelize.INTEGER, allowNull: true },
      recorded_by: { type: Sequelize.INTEGER, allowNull: false },
      notes: { type: Sequelize.STRING(255), allowNull: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
      },
    });
    await ensureIndex(
      queryInterface,
      'lesson_status_records',
      ['timetable_slot_id', 'scheduled_date'],
      { unique: true, name: 'uniq_lesson_status_date' }
    );
    await ensureIndex(queryInterface, 'lesson_status_records', ['scheduled_date', 'status']);

    await grantPermission(
      'lessons.manage',
      'remedial',
      'Create, update, and delete timetable sessions and lessons',
      ['admin', 'remedial_clerk', 'academic_chair']
    );
    await grantPermission(
      'lessons.status.manage',
      'remedial',
      'Record scheduled lesson outcomes',
      ['admin', 'remedial_clerk', 'academic_chair', 'class_teacher']
    );
    await grantPermission(
      'teachers.view',
      'academics',
      'View teachers and their subjects within assigned academic scope',
      ['admin', 'academic_chair', 'class_teacher', 'panel_head']
    );
    await grantPermission(
      'teacher_subjects.view',
      'academics',
      'View teacher-to-subject assignments in assigned sections',
      ['admin', 'remedial_clerk', 'panel_head', 'academic_chair']
    );
    await grantPermission(
      'teacher_subjects.manage',
      'academics',
      'Assign teachers to subjects in assigned sections',
      ['admin', 'panel_head', 'academic_chair']
    );

    console.log('Created lesson sessions, teacher-subject assignments, and lesson status records.');
  } finally {
    await sequelize.close();
  }
}

migrate().catch((error) => {
  console.error('Unable to set up lesson management:', error);
  process.exitCode = 1;
});
